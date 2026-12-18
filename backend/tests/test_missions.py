from collections import Counter
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from nexora.catalog.demo import demo_attributes
from tests.test_compatibility import own
from tests.test_identity import ADDRESS
from tests.test_marketplace import approve, listing, product
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market

ROOT = "/api/v1/missions"


def deadline():
    return (datetime.now(UTC).date() + timedelta(days=14)).isoformat()


def draft(**updates):
    return {
        "title": "Reading corner",
        "domain": "home",
        "intent": "Furnish the reading area",
        "budget": "9000",
        "deadline": deadline(),
        "requirements": {
            "room": {"width_cm": 450, "depth_cm": 400, "height_cm": 260},
            "slots": [{"category": "chairs", "placement": {"x_cm": 0, "y_cm": 0}}],
        },
        **updates,
    }


async def call(client, method, path, data=None, *, expected=200):
    response = await client.request(method, path, json=data)
    assert response.status_code == expected, response.text
    return response.json()


async def offers(market):
    first = await product(
        market,
        category="chairs",
        name="Fixture reading chair",
        sku="MISSION-CHAIR",
        attributes=demo_attributes("chairs", 3),
    )
    table = await product(
        market,
        category="tables",
        name="Fixture reading desk",
        sku="MISSION-DESK",
        attributes=demo_attributes("tables", 3),
    )
    await approve(market, first)
    await approve(market, table)
    chair_offer = await listing(
        market["seller1"], first, price="1000.00", stock=7, days=3
    )
    table_offer = await listing(
        market["seller2"], table, price="1300.00", stock=7, days=4
    )
    return first, table, chair_offer, table_offer


async def approved(market, *, two=True):
    buyer = market["buyer1"]
    chair, table, _, _ = await offers(market)
    data = draft()
    data["requirements"]["slots"][0]["product_id"] = chair["id"]
    if two:
        data["requirements"]["slots"].append(
            {
                "category": "tables",
                "product_id": table["id"],
                "placement": {"x_cm": 180, "y_cm": 0},
            }
        )
    created = await call(buyer, "POST", ROOT, data, expected=201)
    path = f"{ROOT}/{created['id']}"
    result = await call(buyer, "POST", f"{path}/plan", {})
    number = result["versions"][0]["number"]
    result = await call(buyer, "POST", f"{path}/approve", {"version": number})
    assert result["state"] == "APPROVED"
    addr = await call(buyer, "POST", "/api/v1/account/addresses", ADDRESS, expected=201)
    return (
        result,
        path,
        {"version": number, "address_id": addr["id"], "idempotency_key": str(uuid4())},
    )


@pytest.mark.anyio
async def test_intent_validation_isolation_and_version_history(market):
    buyer, other = market["buyer1"], market["buyer2"]
    created = await call(
        buyer,
        "POST",
        ROOT,
        draft(intent="A reading chair", requirements={}),
        expected=201,
    )
    assert created["requirements"]["slots"][0]["category"] == "chairs"
    assert len(created["missing_requirements"]) == 2
    path = f"{ROOT}/{created['id']}"
    assert not await call(other, "GET", ROOT)
    assert (await other.get(path)).status_code == 404
    assert (await other.post(f"{path}/plan", json={})).status_code == 404
    assert (await buyer.post(f"{path}/plan", json={})).status_code == 422
    assert (await buyer.post(f"{path}/approve", json={"version": 1})).status_code == 409
    assert (
        await buyer.post(ROOT, json={**draft(), "state": "FULFILLED"})
    ).status_code == 422
    chair, _, _, _ = await offers(market)
    revised = await call(buyer, "PUT", f"{path}/requirements", draft())
    assert revised["revision"] == 2
    first = await call(buyer, "POST", f"{path}/plan", {"reason": "Initial comparison"})
    assert first["state"] == "AWAITING_APPROVAL"
    old = first["versions"][0]
    updated = await call(
        buyer, "PUT", f"{path}/lock", {"slot": 1, "product_id": chair["id"]}
    )
    assert updated["state"] == "DRAFT"
    newest = await call(
        buyer, "POST", f"{path}/plan", {"reason": "Customer locked chair"}
    )
    assert len(newest["versions"]) > len(first["versions"])
    assert old in newest["versions"]
    assert (
        await buyer.post(f"{path}/approve", json={"version": old["number"]})
    ).status_code == 409
    assert {
        "MissionCreated",
        "RequirementsUpdated",
        "ProductLocked",
        "BundleGenerated",
    } <= {event["kind"] for event in newest["events"]}
    assert [item["sequence"] for item in newest["events"]] == list(
        range(1, len(newest["events"]) + 1)
    )


@pytest.mark.anyio
async def test_purchase_budget_and_requirement_level_fulfillment(market):
    buyer = market["buyer1"]
    mission, path, purchase = await approved(market)
    assert mission["budget_tracking"]["estimated"] == "2300.00"
    assert (
        await buyer.post(f"{path}/purchase", json={**purchase, "version": 900})
    ).status_code == 409
    result = await call(buyer, "POST", f"{path}/purchase", purchase)
    assert len(result["checkout"]["order_ids"]) == 2
    assert result["mission"]["budget_tracking"]["confirmed"] == "2300.00"
    assert result["mission"]["budget_tracking"]["remaining"] == "6700.00"
    assert result["mission"]["budget_tracking"]["reserved"] == "0.00"
    assert all(item["status"] == "ordered" for item in result["mission"]["progress"])
    retry = await call(buyer, "POST", f"{path}/purchase", purchase)
    assert retry["checkout"]["id"] == result["checkout"]["id"]
    assert (
        await buyer.post(f"{path}/purchase", json={**purchase, "simulation": "failure"})
    ).status_code == 409
    assert not (await buyer.get("/api/v1/cart")).json()["lines"]

    by_seller = {order["seller"]: order["id"] for order in result["mission"]["orders"]}
    for index, actor in enumerate(("seller1", "seller2")):
        order_id = None
        for candidate in by_seller.values():
            if (
                await market[actor].get(f"/api/v1/seller/orders/{candidate}")
            ).status_code == 200:
                order_id = candidate
                break
        assert order_id is not None
        await call(
            market[actor],
            "POST",
            f"/api/v1/seller/orders/{order_id}/transition",
            {
                "action": "ship",
                "carrier": "Fixture Transit",
                "tracking_number": f"MISSION-{index}",
            },
        )
        await call(
            market[actor],
            "POST",
            f"/api/v1/seller/orders/{order_id}/transition",
            {"action": "deliver"},
        )
        current = await call(buyer, "GET", path)
        assert current["state"] == (
            "PARTIALLY_FULFILLED" if index == 0 else "FULFILLED"
        )
        assert (
            sum(item["status"] == "fulfilled" for item in current["progress"])
            == index + 1
        )
    kinds = Counter(event["kind"] for event in current["events"])
    assert (
        kinds["OrderPlaced"] == 2
        and kinds["RequirementFulfilled"] == 2
        and kinds["MissionCompleted"] == 1
    )


@pytest.mark.anyio
async def test_cancellation_refunds_and_delays_are_durable(market, monkeypatch):
    buyer = market["buyer1"]
    _, path, purchase = await approved(market, two=False)
    result = await call(buyer, "POST", f"{path}/purchase", purchase)
    order = result["checkout"]["order_ids"][0]
    assert (await buyer.post(f"{path}/cancel")).status_code == 409
    from nexora.missions import service

    monkeypatch.setattr(
        service, "today", lambda: datetime.now(UTC).date() + timedelta(days=20)
    )
    delayed = await call(buyer, "POST", f"{path}/refresh", {})
    assert delayed["state"] == "AT_RISK"
    assert "ShipmentDelayed" in {event["kind"] for event in delayed["events"]}
    await call(buyer, "POST", f"/api/v1/orders/{order}/cancel", {})
    cancelled = await call(buyer, "POST", f"{path}/cancel", {})
    assert cancelled["state"] == "CANCELLED"
    assert cancelled["budget_tracking"]["confirmed"] == "0.00"
    assert cancelled["budget_tracking"]["refunds"] == "1000.00"
    assert cancelled["progress"][0]["status"] == "cancelled"
    assert {"OrderCancelled", "MissionAtRisk", "MissionCancelled"} <= {
        item["kind"] for item in cancelled["events"]
    }
    replayed = await call(buyer, "GET", f"{path}/history")
    assert replayed["state"] == "CANCELLED"
    assert replayed["budget"]["refunds"] == "1000.00"
    assert replayed["budget"]["confirmed"] == "0.00"
    assert replayed["order_statuses"] == {order: "cancelled"}


@pytest.mark.anyio
async def test_declined_checkout_and_all_owned_approval(market):
    buyer = market["buyer1"]
    _, path, purchase = await approved(market, two=False)
    declined = await call(
        buyer, "POST", f"{path}/purchase", {**purchase, "simulation": "failure"}
    )
    assert declined["mission"]["state"] == "FAILED"
    assert declined["mission"]["budget_tracking"]["confirmed"] == "0.00"
    assert declined["mission"]["orders"] == []
    assert "PurchaseFailed" in {
        event["kind"] for event in declined["mission"]["events"]
    }
    item = await own(
        buyer,
        name="Existing chair",
        category="chairs",
        attributes={"width_cm": "50", "depth_cm": "50", "height_cm": "80"},
    )
    data = draft(budget="0")
    data["requirements"]["slots"][0]["owned_product_id"] = item["id"]
    created = await call(buyer, "POST", ROOT, data, expected=201)
    owned_path = f"{ROOT}/{created['id']}"
    planned = await call(buyer, "POST", f"{owned_path}/plan", {})
    ready = await call(
        buyer,
        "POST",
        f"{owned_path}/approve",
        {"version": planned["versions"][0]["number"]},
    )
    assert ready["state"] == "FULFILLED"
    assert ready["progress"][0]["status"] == "owned"
    assert ready["orders"] == []


@pytest.mark.anyio
async def test_time_machine_replays_compares_and_restores_without_reusing_approval(
    market,
):
    buyer, other = market["buyer1"], market["buyer2"]
    mission, path, purchase = await approved(market, two=False)
    original = mission["versions"][0]
    early = await call(buyer, "GET", f"{path}/history?through=1")
    assert early["state"] == "DRAFT" and early["approved_version"] is None
    assert (
        early["visible_versions"] == [] and early["budget"]["authorized"] == "9000.00"
    )
    assert (await other.get(f"{path}/history")).status_code == 404
    assert (
        await other.get(f"{path}/history/versions/{original['number']}")
    ).status_code == 404
    assert (await buyer.get(f"{path}/history?through=99999")).status_code == 404
    explanation = await call(
        buyer, "GET", f"{path}/history/versions/{original['number']}"
    )
    assert explanation["feasible"] and explanation["outcome"]["cost"] == "1000.00"
    assert explanation["approvals"] and explanation["checks"]
    await call(
        buyer,
        "PUT",
        f"{path}/requirements",
        draft(budget="4300.00", requirements=mission["requirements"]),
    )
    planned = await call(
        buyer, "POST", f"{path}/plan", {"reason": "Revised spending cap"}
    )
    new = planned["versions"][0]["number"]
    compared = await call(
        buyer,
        "GET",
        f"{path}/history/compare?previous={original['number']}&current={new}",
    )
    assert compared["deltas"]["cost"] == "0.00"
    assert {change["field"] for change in compared["requirements_changed"]} == {
        "budget"
    }
    assert compared["before"]["approvals"] and not compared["after"]["approvals"]
    restored = await call(
        buyer, "POST", f"{path}/history/restore", {"version": original["number"]}
    )
    assert restored["state"] == "DRAFT" and restored["budget"] == "9000.00"
    assert restored["approved_version"] is None
    assert original in restored["versions"]
    assert "RequirementsRestored" in {event["kind"] for event in restored["events"]}
    assert (await buyer.post(f"{path}/purchase", json=purchase)).status_code == 409
