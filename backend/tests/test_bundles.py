from dataclasses import replace
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy.orm import Session

from nexora.bundles.schemas import OptimizationInput
from nexora.bundles.solver import Option, solve
from nexora.catalog.demo import seed_demo
from nexora.compatibility.evidence import Component
from tests.test_compatibility import PC, own
from tests.test_marketplace import approve, listing, product
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market

API = "/api/v1/bundles/optimize"
ROOM = {"width_cm": 450, "depth_cm": 400, "height_cm": 250}
CHAIR = {"category": "chairs", "placement": {"x_cm": 0, "y_cm": 0}}
TABLE = {"category": "tables", "placement": {"x_cm": 180, "y_cm": 0}}


def quote(price, days, *, seller=None, stock=1, preferences=0):
    product = Component(uuid4(), "Chair", "chairs", {})
    return Option(
        product, Decimal(price), preferences, uuid4(), seller or uuid4(), stock, days
    )


def compatible(_items):
    return {"status": "compatible", "preferences": []}


def test_pareto_ranking_and_limited_search():
    inputs = OptimizationInput(
        domain="home", slots=[CHAIR], budget="100", priority="delivery"
    )
    quick, low_price, dominated = quote("30", 2), quote("20", 4), quote("45", 5)
    plans, details = solve([[low_price, quick, dominated]], inputs, [], compatible)
    assert [item.objectives()[:2] for item in plans] == [
        (Decimal("30"), 2),
        (Decimal("20"), 4),
    ]
    assert details["counts"]["feasible"] == 3 and not details["branches_limited"]
    plans, details = solve([[low_price, quick]], inputs, [], compatible, max_branches=2)
    assert len(plans) == 1 and details["branches_limited"]


def test_budget_stock_reuse_and_seller_limits():
    inputs = OptimizationInput(
        domain="home", slots=[CHAIR, TABLE], budget="100", max_vendors=1
    )
    first, different_seller = quote("30", 2), quote("20", 1)
    second = replace(first, product=replace(first.product, id=uuid4()))
    plans, details = solve(
        [[first], [different_seller, second]], inputs, [], compatible
    )
    assert (
        plans == []
        and details["counts"]["stock_pruned"] == 1
        and details["counts"]["vendor_pruned"] == 1
    )
    plans, details = solve(
        [[replace(first, stock=2)], [replace(second, stock=2)]], inputs, [], compatible
    )
    assert plans[0].cost == Decimal("60")
    assert details["counts"]["feasible"] == 1
    plans, details = solve([[quote("120", 2)]], inputs, [], compatible)
    assert plans == [] and details["counts"]["budget_pruned"] == 1
    owned = Option(Component(uuid4(), "Owned Chair", "chairs", {}))
    plans, details = solve([[owned], [owned]], inputs, [], compatible)
    assert plans == [] and details["counts"]["ownership_pruned"] == 1


@pytest.mark.anyio
async def test_live_offers_room_fit_customer_requirements_and_read_only_plans(
    market, test_engine
):
    with Session(test_engine) as db, db.begin():
        seed_demo(db)
    buyer = market["buyer1"]
    data = {
        "domain": "home",
        "budget": "12000",
        "max_delivery_days": 10,
        "max_vendors": 2,
        "slots": [CHAIR, TABLE],
        "room": ROOM,
        "priority": "price",
    }
    response = await buyer.post(API, json=data)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["status"] == "feasible"
    assert result["bundles"] and result["diagnostics"]["elapsed_ms"] > 0
    assert result["diagnostics"]["counts"]["evaluated"] > 1
    for bundle in result["bundles"]:
        assert bundle["compatibility"]["status"] == "compatible"
        assert 1 <= bundle["vendor_count"] <= 2
        assert 1 <= bundle["delivery_days"] <= 10
        assert (
            sum(Decimal(line["subtotal"]) for line in bundle["lines"])
            == Decimal(bundle["cost"])
            <= 12000
        )
        for line in bundle["lines"]:
            product = (
                await buyer.get(f"/api/v1/catalog/products/{line['slug']}")
            ).json()
            offer = next(
                offer
                for offer in product["offers"]
                if offer["id"] == line["listing_id"]
            )
            assert Decimal(offer["unit_price"]) * line["quantity"] == Decimal(
                line["subtotal"]
            )
            assert offer["available"] >= line["quantity"]
    assert (await buyer.get("/api/v1/cart")).json()["lines"] == []
    result = (await buyer.post(API, json={**data, "budget": "1"})).json()
    assert result["status"] == "no_feasible_in_scope" and not result["bundles"]
    result = (
        await buyer.post(API, json={**data, "room": {**ROOM, "width_cm": 5}})
    ).json()
    assert result["status"] == "no_feasible_in_scope"
    assert any(
        "does not fit inside the room" in reason
        for reason in result["diagnostics"]["frequent_conflicts"]
    )
    result = (
        await buyer.post(
            API,
            json={
                **data,
                "slots": [{**CHAIR, "must_match": {"colour": "unpublished colour"}}],
            },
        )
    ).json()
    assert not result["bundles"] and result["slots"][0]["candidates"] == 0


@pytest.mark.anyio
async def test_saved_room_and_reusable_owned_products_are_customer_scoped(market):
    buyer, other = market["buyer1"], market["buyer2"]
    chair = await own(
        buyer,
        name="Oak chair",
        category="chairs",
        attributes={
            "width_cm": "52",
            "depth_cm": "47",
            "height_cm": "95",
            "colour": "olive",
        },
    )
    table = await own(
        buyer,
        name="Oak table",
        category="tables",
        attributes={"width_cm": "120", "depth_cm": "70", "height_cm": "95"},
    )
    await own(
        other,
        name="Other buyer's table",
        category="tables",
        attributes={"width_cm": "90", "depth_cm": "50", "height_cm": "80"},
    )
    saved = await buyer.post(
        "/api/v1/compatibility/configurations",
        json={
            "domain": "home",
            "name": "Reading room",
            "requirements": ROOM,
            "items": [
                {"owned_product_id": chair["id"], "placement": CHAIR["placement"]}
            ],
        },
    )
    assert saved.status_code == 201, saved.text
    data = {
        "domain": "home",
        "budget": "0",
        "configuration_id": saved.json()["id"],
        "slots": [TABLE],
    }
    result = (await buyer.post(API, json=data)).json()
    assert result["status"] == "feasible"
    assert result["bundles"][0]["lines"] == []
    assert {item["id"] for item in result["bundles"][0]["reused_products"]} == {
        chair["id"],
        table["id"],
    }
    assert (await other.post(API, json=data)).status_code == 404
    assert (await market["seller1"].post(API, json=data)).status_code == 403
    assert (
        await buyer.post(API, json=data, headers={"Origin": "https://example.invalid"})
    ).status_code == 403
    assert (
        await buyer.post(API, json={**data, "replace_owned_product_ids": [table["id"]]})
    ).status_code == 404
    result = (await buyer.post(API, json={**data, "reuse_owned": False})).json()
    assert not result["bundles"]
    result = (await buyer.post(API, json={**data, "room": {}})).json()
    assert result["status"] == "insufficient_specifications" and not result["bundles"]


@pytest.mark.anyio
async def test_pc_bundle_skips_cheaper_incompatible_gpu(market):
    buyer, seller = market["buyer1"], market["seller1"]
    owned = [
        await own(buyer, name=category, category=category, attributes=attributes)
        for category, attributes in PC.items()
        if category != "graphics-cards"
    ]
    profile = await buyer.post(
        "/api/v1/compatibility/configurations",
        json={
            "name": "My workstation",
            "domain": "pc",
            "items": [{"owned_product_id": item["id"]} for item in owned],
        },
    )
    assert profile.status_code == 201, profile.text
    options = []
    for index, (length, price) in enumerate([("350", "450.00"), ("290", "550.00")]):
        item = await product(
            market,
            category="graphics-cards",
            name=f"Fixture GPU {length} mm",
            sku=f"FIXTURE-GPU-{index}",
            attributes={
                **PC["graphics-cards"],
                "length_mm": length,
                "interface": "PCIe",
                "memory_type": "GDDR6",
                "memory_gb": "8",
            },
        )
        await approve(market, item)
        options.append(await listing(seller, item, price=price))
    result = await buyer.post(
        API,
        json={
            "domain": "pc",
            "configuration_id": profile.json()["id"],
            "budget": "600.00",
            "slots": [{"category": "graphics-cards"}],
        },
    )
    assert result.status_code == 200, result.text
    body = result.json()
    assert body["status"] == "feasible"
    assert body["diagnostics"]["counts"]["compatibility_pruned"] == 1
    assert [line["listing_id"] for line in body["bundles"][0]["lines"]] == [
        options[1]["id"]
    ]
    assert body["bundles"][0]["cost"] == "550.00"
