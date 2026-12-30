"""Storefront, saved items, guest carts, checkout options, returns and support."""

import asyncio
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from nexora.catalog.demo import seed_demo
from nexora.catalog.models import Inventory, InventoryReservation, PriceSnapshot
from nexora.commerce.models import OrderEvent
from nexora.commerce.pricing import share
from tests.test_identity import ADDRESS, PASSWORD, login, register
from tests.test_identity import clients as clients
from tests.test_marketplace import API, approve, listing, prepare, product
from tests.test_marketplace import market as market

pytestmark = pytest.mark.anyio


async def ready(market, **offer):
    item = await product(market)
    await approve(market, item)
    return item, await listing(market["seller1"], item, **offer)


async def place(market, offer, count=1, **options):
    buyer = market["buyer1"]
    data = {**await prepare(buyer, offer, count), **options}
    query = {
        key: options[key]
        for key in ("delivery", "promo_code", "only")
        if key in options
    }
    cart = (await buyer.get(f"{API}/cart", params=query)).json()
    data["quote"] = cart["quote"]
    result = await buyer.post(f"{API}/checkout", json=data)
    assert result.status_code == 200, result.text
    return result.json(), data


async def deliver(market, order_id, tracking="RET-1"):
    path = f"{API}/seller/orders/{order_id}/transition"
    for body in (
        {"action": "ship", "carrier": "Test Carrier", "tracking_number": tracking},
        {"action": "deliver"},
    ):
        response = await market["seller1"].post(path, json=body)
        assert response.status_code == 200, response.text


async def promotion(market, **changes):
    now = datetime.now(UTC)
    body = {
        "code": "SAVE10",
        "description": "Ten percent off",
        "percent": 10,
        "starts_at": (now - timedelta(hours=1)).isoformat(),
        "ends_at": (now + timedelta(days=1)).isoformat(),
        **changes,
    }
    response = await market["admin"].post(f"{API}/admin/promotions", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_discount_shares_add_up_to_the_discount():
    for total, parts in (
        ("10.00", ["1.00", "1.00", "1.00"]),
        ("0.01", ["5.00", "5.00", "5.00"]),
        ("99.99", ["33.33", "0.01", "66.66"]),
    ):
        shares = share(Decimal(total), [Decimal(part) for part in parts])
        assert sum(shares) == Decimal(total) and min(shares) >= 0


async def test_search_facets_recovery_and_suggestions(clients, test_engine):
    with Session(test_engine) as db, db.begin():
        seed_demo(db)
    async with clients() as guest:

        async def get(path, **params):
            response = await guest.get(f"{API}{path}", params=params)
            assert response.status_code == 200, response.text
            return response.json()

        words = await get("/catalog/products", q="olive chair", size=48)
        assert words["total"] and all(
            item["category"] == "chairs" and item["attributes"]["colour"] == "Olive"
            for item in words["items"]
        )
        typo = await get("/catalog/products", q="moniter")
        assert typo["total"] == 0
        assert typo["recovery"] == {"kind": "spelling", "query": "monitor", "total": 10}
        partial = await get("/catalog/products", q="chair spaceship")
        assert partial["total"] == 0 and partial["recovery"]["kind"] == "partial"
        loose = await get("/catalog/products", q="chair spaceship", loose=True)
        assert loose["total"] == partial["recovery"]["total"] > 0
        nothing = await get("/catalog/products", q="zzzzqqqq")
        assert nothing["total"] == 0 and nothing["recovery"] is None

        either = await get(
            "/catalog/products",
            category="chairs",
            attribute=["colour:Olive", "colour:Sand"],
            size=48,
        )
        assert {item["attributes"]["colour"] for item in either["items"]} == {
            "Olive",
            "Sand",
        }
        facets = await get(
            "/catalog/facets", category="chairs", attribute=["colour:Olive"]
        )
        colours = {row["value"]: row["count"] for row in facets["attributes"]["colour"]}
        # A chosen colour must not hide the other colours.
        assert colours == {"Sand": 3, "Olive": 3, "Charcoal": 3, "Natural": 3}
        assert sum(row["count"] for row in facets["attributes"]["material"]) == 3
        assert {row["value"]: row["count"] for row in facets["categories"]}[
            "tables"
        ] == 12
        stocked = await get("/catalog/products", available=True, size=48)
        assert facets["in_stock"] <= 12 and all(
            item["in_stock"] for item in stocked["items"]
        )
        assert (
            await guest.get(f"{API}/catalog/facets?category=nope")
        ).status_code == 422

        # Everyday words lead to the right shelf, and "desk" is not "desktop".
        desks = await get("/catalog/products", q="desk", size=48)
        assert desks["total"] == 12
        assert {item["category"] for item in desks["items"]} == {"tables"}
        assert (await get("/catalog/suggest", q="gpus"))["categories"][0][
            "slug"
        ] == "graphics-cards"

        ideas = await get("/catalog/suggest", q="chai")
        assert ideas["categories"][0]["slug"] == "chairs" and ideas["products"]
        first = words["items"][0]["slug"]
        related = await get(f"/catalog/products/{first}/related")
        assert len(related["similar"]) == 4 and related["goes_with"]
        assert first not in {item["slug"] for item in related["similar"]}
        pair = await get(
            "/catalog/compare", slug=["demo-monitors-01", "demo-monitors-02"]
        )
        assert [item["slug"] for item in pair] == [
            "demo-monitors-01",
            "demo-monitors-02",
        ]
        assert (
            await guest.get(f"{API}/catalog/compare?slug=demo-monitors-01")
        ).status_code == 422
        sitemap = await guest.get("/sitemap.xml")
        assert "/shop/demo-monitors-01</loc>" in sitemap.text
        assert "/account" not in sitemap.text


async def test_guest_quote_and_repeatable_merge(market):
    item, offer = await ready(market, stock=3)
    buyer = market["buyer1"]
    lines = [{"listing_id": offer["id"], "quantity": 2}]
    async_guest = await market["admin"].post(
        f"{API}/cart/quote",
        json={"items": [*lines, {"listing_id": str(uuid4()), "quantity": 1}]},
    )
    quote = async_guest.json()
    assert quote["total"] == "2469.00" and len(quote["lines"]) == 1
    assert (await buyer.get(f"{API}/cart")).json()["lines"] == []

    merge = {
        "cart": [{"listing_id": offer["id"], "quantity": 9}],
        "saved": [item["id"], str(uuid4())],
        "viewed": [item["id"]],
    }
    first = (await buyer.post(f"{API}/account/merge", json=merge)).json()
    assert first["cart"]["lines"][0]["quantity"] == 3 and first["saved"] == 1
    assert first["changes"][0]["result"] == "reduced"
    again = (await buyer.post(f"{API}/account/merge", json=merge)).json()
    assert again["cart"]["lines"][0]["quantity"] == 3 and again["saved"] == 0
    assert [row["id"] for row in (await buyer.get(f"{API}/recent")).json()] == [
        item["id"]
    ]
    assert (await market["buyer2"].get(f"{API}/lists")).json() == []


async def test_add_increments_and_save_for_later(market):
    _, offer = await ready(market, stock=3)
    buyer = market["buyer1"]
    path = f"{API}/cart/items/{offer['id']}"
    results = await asyncio.gather(
        *(buyer.post(path, json={"quantity": 1}) for _ in range(3))
    )
    assert {result.status_code for result in results} == {200}
    cart = (await buyer.get(f"{API}/cart")).json()
    assert cart["lines"][0]["quantity"] == 3
    assert (await buyer.post(path, json={"quantity": 1})).status_code == 409
    saved = (await buyer.post(f"{path}/save")).json()
    assert saved["lines"] == [] and saved["saved"][0]["quantity"] == 3
    assert saved["total"] == "0.00" and not saved["checkout_available"]
    assert (await buyer.post(f"{path}/save")).status_code == 404
    back = (await buyer.post(path, json={"quantity": 1})).json()
    assert back["lines"][0]["quantity"] == 1 and back["saved"] == []


async def test_promotion_delivery_and_partial_checkout(market):
    item, offer = await ready(market, price="1000.00", stock=5)
    seller, buyer = market["seller1"], market["buyer1"]
    second = await product(market, sku="TEST-CPU-300", name="Another CPU")
    await approve(market, second)
    other = await listing(seller, second, price="500.00")
    policy = {"express_fee": "150.00", "express_days": 1, "return_days": 7}
    assert (
        await seller.put(f"{API}/seller/policy", json={"express_fee": "1.00"})
    ).status_code == 422
    assert (await buyer.put(f"{API}/seller/policy", json=policy)).status_code == 403
    assert (await seller.put(f"{API}/seller/policy", json=policy)).json()[
        "express_fee"
    ] == "150.00"
    created = await promotion(market, minimum_subtotal="800.00")
    assert (await buyer.post(f"{API}/admin/promotions", json={})).status_code == 403
    await buyer.post(f"{API}/cart/items/{other['id']}", json={"quantity": 1})

    small = (await buyer.get(f"{API}/cart", params={"promo_code": "save10"})).json()
    assert small["discount"] == "0.00" and "800.00" in small["promotion"]["problem"]
    receipt, data = await place(
        market,
        offer,
        2,
        delivery="express",
        promo_code="SAVE10",
        only=[offer["id"]],
    )
    order = (await buyer.get(f"{API}/orders/{receipt['order_ids'][0]}")).json()
    assert (order["subtotal"], order["discount"], order["delivery_charge"]) == (
        "2000.00",
        "200.00",
        "150.00",
    )
    assert order["total"] == order["payments"][0]["amount"] == "1950.00"
    assert order["delivery_days"] == 1 and order["return_days"] == 7
    assert [
        line["id"] for line in (await buyer.get(f"{API}/cart")).json()["lines"]
    ] == [other["id"]]
    repeat = await buyer.post(f"{API}/checkout", json=data)
    assert repeat.json() == receipt
    used = (
        await buyer.get(
            f"{API}/cart", params={"promo_code": "SAVE10", "only": other["id"]}
        )
    ).json()
    assert not used["promotion"]["applied"]
    listed = (await market["admin"].get(f"{API}/admin/promotions")).json()
    assert listed[0]["used"] == 1
    paused = await market["admin"].put(
        f"{API}/admin/promotions/{created['id']}", json={"active": False}
    )
    assert paused.json()["active"] is False
    assert (await buyer.get(f"{API}/promotions")).json() == []


async def test_last_redemption_goes_to_one_buyer(market, test_engine):
    _, offer = await ready(market, price="1000.00", stock=9)
    await promotion(market, max_redemptions=1)
    bodies = []
    for name in ("buyer1", "buyer2"):
        body = await prepare(market[name], offer)
        body["promo_code"] = "SAVE10"
        body["quote"] = (
            await market[name].get(f"{API}/cart", params={"promo_code": "SAVE10"})
        ).json()["quote"]
        bodies.append(market[name].post(f"{API}/checkout", json=body))
    codes = sorted(result.status_code for result in await asyncio.gather(*bodies))
    assert codes == [200, 409]


async def test_pin_outside_the_sellers_area_blocks_checkout(market):
    item, offer = await ready(market)
    await market["seller1"].put(f"{API}/seller/policy", json={"pin_prefixes": ["11"]})
    path = f"{API}/catalog/products/{item['slug']}/serviceability"
    guest = market["buyer1"]
    assert (await guest.get(path, params={"pin": "110001"})).json()[0]["serviceable"]
    assert (await guest.get(path, params={"pin": "682001"})).json()[0][
        "serviceable"
    ] is False
    assert (await guest.get(path, params={"pin": "12"})).status_code == 422
    data = await prepare(guest, offer)
    address = await guest.post(
        f"{API}/account/addresses",
        json={**ADDRESS, "country_code": "IN", "postal_code": "682001"},
    )
    blocked = await guest.post(
        f"{API}/checkout", json={**data, "address_id": address.json()["id"]}
    )
    assert blocked.status_code == 409 and "682001" in blocked.json()["error"]["message"]


async def test_late_payment_results_are_applied_once(market, test_engine):
    _, offer = await ready(market, stock=2)
    buyer = market["buyer1"]
    receipt, _ = await place(market, offer, 2, simulation="delayed")
    assert receipt["status"] == "pending"
    order = f"{API}/orders/{receipt['order_ids'][0]}"
    assert (await buyer.get(order)).json()["status"] == "pending"
    # The stock is held, so nobody else can buy it meanwhile.
    assert (
        await market["buyer2"].put(
            f"{API}/cart/items/{offer['id']}", json={"quantity": 1}
        )
    ).status_code == 409
    callback = f"{API}/checkout/{receipt['id']}/payment-result"
    assert (
        await market["buyer2"].post(callback, json={"result": "success"})
    ).status_code == 404
    answers = await asyncio.gather(
        *(buyer.post(callback, json={"result": "success"}) for _ in range(2))
    )
    assert [answer.json()["status"] for answer in answers] == ["succeeded"] * 2
    late = await buyer.post(callback, json={"result": "failure"})
    assert late.json()["status"] == "succeeded"
    assert (await buyer.get(order)).json()["status"] == "confirmed"
    with Session(test_engine) as db:
        assert db.get(Inventory, UUID(offer["id"])).on_hand == 0


async def test_failed_and_expired_late_payments(market, test_engine):
    _, offer = await ready(market, stock=1)
    buyer = market["buyer1"]
    receipt, _ = await place(market, offer, simulation="delayed")
    failed = await buyer.post(
        f"{API}/checkout/{receipt['id']}/payment-result", json={"result": "failure"}
    )
    assert failed.json()["status"] == "declined"
    assert (await buyer.get(f"{API}/cart")).json()["lines"][0]["quantity"] == 1

    receipt, _ = await place(market, offer, simulation="delayed")
    past = datetime.now(UTC) - timedelta(hours=1)
    with Session(test_engine) as db, db.begin():
        db.execute(
            update(InventoryReservation)
            .where(InventoryReservation.state == "active")
            .values(created_at=past, expires_at=past + timedelta(minutes=1))
        )
        db.get(Inventory, UUID(offer["id"])).on_hand = 0
    result = await buyer.post(
        f"{API}/checkout/{receipt['id']}/payment-result", json={"result": "success"}
    )
    assert result.json()["status"] == "declined"
    order = (await buyer.get(f"{API}/orders/{receipt['order_ids'][0]}")).json()
    assert order["status"] == "cancelled"
    assert order["payments"][0]["status"] == "reversed"

    with Session(test_engine) as db, db.begin():
        db.get(Inventory, UUID(offer["id"])).on_hand = 1
    receipt, _ = await place(market, offer, simulation="cancelled")
    assert receipt["status"] == "cancelled" and receipt["order_ids"] == []


async def test_return_refund_replacement_and_limits(market, test_engine):
    _, offer = await ready(market, price="1000.00", stock=5)
    seller, buyer = market["seller1"], market["buyer1"]
    await seller.put(f"{API}/seller/policy", json={"return_days": 7})
    await promotion(market)
    receipt, _ = await place(market, offer, 3, promo_code="SAVE10")
    order_id = receipt["order_ids"][0]
    order = (await buyer.get(f"{API}/orders/{order_id}")).json()
    body = {
        "order_item_id": order["items"][0]["id"],
        "kind": "return",
        "quantity": 2,
        "reason": "does_not_fit",
    }
    path = f"{API}/orders/{order_id}/returns"
    assert (await buyer.post(path, json=body)).status_code == 409
    await deliver(market, order_id)
    assert (await market["buyer2"].post(path, json=body)).status_code == 404
    opened = await buyer.post(path, json=body)
    assert opened.status_code == 201, opened.text
    request = opened.json()["returns"][0]
    # Two of three units at ₹1,000 less their share of the 10% discount.
    assert request["refund_amount"] == "1800.00"
    assert (await buyer.post(path, json=body)).status_code == 409

    action = f"{API}/seller/orders/{order_id}/returns/{request['id']}"
    assert (
        await market["seller2"].post(action, json={"action": "approve"})
    ).status_code == 404
    assert (await seller.post(action, json={"action": "refund"})).status_code == 409
    assert (await seller.post(action, json={"action": "reject"})).status_code == 422
    for step in (
        {"action": "approve"},
        {"action": "receive", "restock": True},
        {"action": "refund"},
    ):
        response = await seller.post(action, json=step)
        assert response.status_code == 200, response.text
    settled = response.json()["returns"][0]
    assert settled["status"] == "refunded" and settled["refund_reference"]
    assert (await seller.post(action, json={"action": "refund"})).status_code == 409
    with Session(test_engine) as db:
        assert db.get(Inventory, UUID(offer["id"])).on_hand == 4

    swap = await buyer.post(path, json={**body, "kind": "replacement", "quantity": 1})
    swap_id = swap.json()["returns"][1]["id"]
    action = f"{API}/admin/orders/{order_id}/returns/{swap_id}"
    assert (await buyer.post(action, json={"action": "approve"})).status_code == 403
    for step in (
        {"action": "approve"},
        {"action": "receive"},
        {"action": "replace", "carrier": "Test Carrier", "tracking_number": "RET-2"},
    ):
        response = await market["admin"].post(action, json=step)
        assert response.status_code == 200, response.text
    assert response.json()["returns"][1]["status"] == "replaced"
    assert len(response.json()["shipments"]) == 2
    kinds = [event["kind"] for event in response.json()["events"]]
    assert kinds[:3] == ["placed", "shipped", "delivered"]
    assert kinds[-1] == "replacement_replaced"

    report = (await seller.get(f"{API}/seller/reports")).json()
    assert (report["takings"], report["refunded"], report["net"]) == (
        "2700.00",
        "1800.00",
        "900.00",
    )
    assert report["units"] == 3 and report["orders"] == 1


async def test_return_window_closes(market, test_engine):
    _, offer = await ready(market)
    await market["seller1"].put(f"{API}/seller/policy", json={"return_days": 7})
    receipt, _ = await place(market, offer)
    order_id = receipt["order_ids"][0]
    await deliver(market, order_id)
    with Session(test_engine) as db, db.begin():
        db.execute(
            update(OrderEvent)
            .where(OrderEvent.kind == "delivered")
            .values(created_at=datetime.now(UTC) - timedelta(days=8))
        )
    order = (await market["buyer1"].get(f"{API}/orders/{order_id}")).json()
    late = await market["buyer1"].post(
        f"{API}/orders/{order_id}/returns",
        json={
            "order_item_id": order["items"][0]["id"],
            "kind": "return",
            "quantity": 1,
            "reason": "changed_mind",
        },
    )
    assert late.status_code == 409 and "7-day" in late.json()["error"]["message"]


async def test_reviews_need_a_delivered_order_and_can_be_moderated(market):
    item, offer = await ready(market)
    buyer = market["buyer1"]
    body = {
        "product_id": item["id"],
        "rating": 4,
        "title": "Runs cool",
        "body": "Quiet under load in my case.",
    }
    receipt, _ = await place(market, offer)
    assert (await buyer.put(f"{API}/account/reviews", json=body)).status_code == 403
    await deliver(market, receipt["order_ids"][0])
    assert (
        await market["buyer2"].put(f"{API}/account/reviews", json=body)
    ).status_code == 403
    review = (await buyer.put(f"{API}/account/reviews", json=body)).json()
    edited = await buyer.put(f"{API}/account/reviews", json={**body, "rating": 5})
    assert edited.json()["id"] == review["id"]
    path = f"{API}/catalog/products/{item['slug']}"
    assert (await buyer.get(path)).json()["rating"] == {"average": "5.0", "count": 1}
    best = await buyer.get(f"{API}/catalog/products?rating=4&sort=rating")
    assert best.json()["total"] == 1
    moderate = f"{API}/admin/reviews/{review['id']}"
    assert (await buyer.put(moderate, json={"status": "hidden"})).status_code == 403
    await market["admin"].put(moderate, json={"status": "hidden"})
    assert (await buyer.get(f"{path}/reviews")).json()["total"] == 0
    await buyer.put(f"{API}/account/reviews", json=body)
    assert (await buyer.get(path)).json()["rating"] is None


async def test_cards_by_id_or_address_carry_the_offer_to_add(market):
    item, offer = await ready(market, price="1000.00", stock=2)
    hidden = await product(market, name="Unreviewed card fixture", sku="CARD-HIDDEN")
    buyer = market["buyer1"]
    reply = await buyer.get(
        f"{API}/catalog/cards",
        params={"slug": [item["slug"], "no-such-product", hidden["slug"]]},
    )
    assert reply.status_code == 200, reply.text
    assert [card["slug"] for card in reply.json()] == [item["slug"]]
    card = reply.json()[0]
    assert card["offer"]["id"] == offer["id"]
    assert card["in_stock"] is True and card["from_price"] == "1000.00"
    # The same product asked for both ways comes back once.
    both = await buyer.get(
        f"{API}/catalog/cards", params={"id": item["id"], "slug": item["slug"]}
    )
    assert len(both.json()) == 1
    added = await buyer.post(
        f"{API}/cart/items/{card['offer']['id']}", json={"quantity": 1}
    )
    assert added.status_code in {200, 201}, added.text
    crowd = {"slug": [f"product-{number}" for number in range(61)]}
    assert (await buyer.get(f"{API}/catalog/cards", params=crowd)).status_code == 422


async def test_lists_alerts_history_and_isolation(market, test_engine):
    item, offer = await ready(market, price="1000.00", stock=0)
    seller, buyer, other = (market[key] for key in ("seller1", "buyer1", "buyer2"))
    made = await buyer.post(
        f"{API}/lists", json={"name": "Desk", "items": [{"product_id": item["id"]}]}
    )
    assert made.status_code == 201, made.text
    key = made.json()["id"]
    assert (await buyer.post(f"{API}/lists", json={"name": "Desk"})).status_code == 409
    assert made.json()["items"][0]["available"] is False
    for method, path in (
        ("PUT", f"{API}/lists/{key}"),
        ("DELETE", f"{API}/lists/{key}"),
        ("POST", f"{API}/lists/{key}/cart"),
    ):
        reply = await other.request(
            method, path, json={"name": "Mine"} if method == "PUT" else None
        )
        assert reply.status_code == 404
    for alert in ({"kind": "stock"}, {"kind": "price", "target": "900.00"}):
        assert (
            await buyer.post(f"{API}/alerts", json={"product_id": item["id"], **alert})
        ).status_code == 201
    assert (
        await buyer.post(
            f"{API}/alerts", json={"product_id": item["id"], "kind": "price"}
        )
    ).status_code == 422
    listing_path = f"{API}/seller/listings/{offer['id']}"
    await seller.put(f"{listing_path}/inventory", json={"stock": 4})
    inbox = (await buyer.get(f"{API}/notifications")).json()
    assert inbox["unread"] == 1 and "back in stock" in inbox["items"][0]["title"]
    terms = {"delivery_days": 4, "active": True}
    await seller.put(listing_path, json={"unit_price": "950.00", **terms})
    assert (await buyer.get(f"{API}/notifications")).json()["total"] == 1
    await seller.put(listing_path, json={"unit_price": "899.00", **terms})
    await seller.put(listing_path, json={"unit_price": "899.00", **terms})
    inbox = (await buyer.get(f"{API}/notifications")).json()
    assert inbox["total"] == 2 and "899.00" in inbox["items"][0]["title"]
    await buyer.post(f"{API}/notifications/read")
    assert (await buyer.get(f"{API}/notifications")).json()["unread"] == 0

    history = (await buyer.get(f"{API}/catalog/products/{item['slug']}/prices")).json()
    assert [point["price"] for point in history["series"][0]["points"]] == [
        "1000.00",
        "950.00",
        "899.00",
    ]
    assert history["lowest"] == "899.00" and history["changes"] == 2
    with Session(test_engine) as db:
        assert len(db.scalars(select(PriceSnapshot)).all()) == 3

    filled = (await buyer.post(f"{API}/lists/{key}/cart")).json()
    assert filled["cart"]["lines"][0]["quantity"] == 1 and not filled["skipped"]
    ids = (await buyer.put(f"{API}/saved/{item['id']}")).json()
    assert ids == [item["id"]]
    assert (await buyer.delete(f"{API}/saved/{item['id']}")).json() == []
    assert all(not row["items"] for row in (await buyer.get(f"{API}/lists")).json())
    quiet = {"orders": False, "alerts": True, "support": True}
    saved = (await buyer.put(f"{API}/account/preferences", json=quiet)).json()
    assert saved["orders"] is False and saved["channels"] == ["in_app"]


async def test_support_requests_reach_the_right_people(market):
    _, offer = await ready(market)
    buyer, other = market["buyer1"], market["buyer2"]
    receipt, _ = await place(market, offer)
    order_id = receipt["order_ids"][0]
    body = {
        "topic": "delivery",
        "subject": "Where is it?",
        "message": "No update since yesterday.",
        "order_id": order_id,
    }
    assert (await other.post(f"{API}/support/tickets", json=body)).status_code == 404
    ticket = (await buyer.post(f"{API}/support/tickets", json=body)).json()
    path = f"/{ticket['id']}/replies"
    assert (await other.get(f"{API}/support/tickets/{ticket['id']}")).status_code == 404
    assert (await market["seller2"].get(f"{API}/seller/tickets")).json()["total"] == 0
    assert (
        await market["seller2"].post(
            f"{API}/seller/tickets{path}", json={"message": "Hello"}
        )
    ).status_code == 404
    answered = await market["seller1"].post(
        f"{API}/seller/tickets{path}", json={"message": "It ships today."}
    )
    assert answered.json()["status"] == "answered"
    reopened = await buyer.post(
        f"{API}/support/tickets{path}", json={"message": "Thank you."}
    )
    assert reopened.json()["status"] == "open"
    assert (await buyer.get(f"{API}/admin/tickets")).status_code == 403
    closed = await market["admin"].post(f"{API}/admin/tickets/{ticket['id']}/close")
    assert closed.json()["status"] == "closed"
    assert (
        await market["admin"].post(
            f"{API}/admin/tickets{path}", json={"message": "Late"}
        )
    ).status_code == 409


async def test_reorder_uses_current_stock_and_price(market):
    _, offer = await ready(market, price="100.00", stock=3)
    seller, buyer = market["seller1"], market["buyer1"]
    receipt, _ = await place(market, offer, 2)
    await seller.put(
        f"{API}/seller/listings/{offer['id']}",
        json={"unit_price": "120.00", "delivery_days": 4, "active": True},
    )
    path = f"{API}/orders/{receipt['order_ids'][0]}/reorder"
    assert (await market["buyer2"].post(path)).status_code == 404
    result = (await buyer.post(path)).json()
    assert result["cart"]["total"] == "120.00"
    assert result["changes"][0]["result"] == "reduced"


async def test_passwords_sessions_and_assisted_recovery(clients, market):
    admin = market["admin"]
    async with clients() as first, clients() as second:
        await register(first, "forgetful@example.com")
        await login(first, "forgetful@example.com")
        await login(second, "forgetful@example.com")
        sessions = (await first.get(f"{API}/account/sessions")).json()
        assert len(sessions) == 2 and sum(row["current"] for row in sessions) == 1
        fresh = "a different password"
        change = {"current_password": "wrong password!", "new_password": fresh}
        path = f"{API}/account/password"
        assert (await first.put(path, json=change)).status_code == 403
        change["current_password"] = PASSWORD
        assert (await first.put(path, json=change)).status_code == 204
        assert (await first.get(f"{API}/auth/me")).status_code == 200
        assert (await second.get(f"{API}/auth/me")).status_code == 401

        for email in (
            "forgetful@example.com",
            "nobody@example.com",
            "admin@example.com",
        ):
            answer = await second.post(f"{API}/auth/recovery", json={"email": email})
            assert answer.status_code == 202 and answer.json() == {"status": "received"}
        waiting = (await admin.get(f"{API}/admin/recovery")).json()
        assert [row["email"] for row in waiting] == ["forgetful@example.com"]
        assert (await first.get(f"{API}/admin/recovery")).status_code == 403
        issued = await admin.post(f"{API}/admin/recovery/{waiting[0]['id']}/link")
        token = issued.json()["link"].partition("#")[2]
        done = {"token": token, "new_password": "yet another password"}
        finish = f"{API}/auth/recovery/complete"
        assert (await second.post(finish, json=done)).status_code == 204
        assert (await second.post(finish, json=done)).status_code == 410
        assert (await first.get(f"{API}/auth/me")).status_code == 401
        entered = await login(
            second, "forgetful@example.com", password="yet another password"
        )
        assert entered.status_code == 200
    history = (await admin.get(f"{API}/admin/audit?action=recovery")).json()
    assert {row["action"] for row in history["items"]} == {
        "recovery.requested",
        "recovery.issued",
        "recovery.completed",
    }


async def test_admin_operations_and_hidden_categories(market):
    item, offer = await ready(market)
    admin, buyer = market["admin"], market["buyer1"]
    for path in ("health", "audit", "categories", "orders", "promotions", "reviews"):
        assert (await buyer.get(f"{API}/admin/{path}")).status_code == 403
        assert (await admin.get(f"{API}/admin/{path}")).status_code == 200
    health = (await admin.get(f"{API}/admin/health")).json()
    assert (
        health["database"]["migration"] == "0013" and health["payments"] == "simulated"
    )
    change = {"name": "CPUs", "hidden": True}
    path = f"{API}/admin/categories/processors"
    assert (await admin.put(path, json=change)).status_code == 200
    assert (await buyer.get(f"{API}/catalog/products")).json()["total"] == 0
    names = {
        row["slug"] for row in (await buyer.get(f"{API}/catalog/categories")).json()
    }
    assert "processors" not in names
    await admin.put(path, json={**change, "hidden": False})
    receipt, _ = await place(market, offer)
    cancelled = await admin.post(f"{API}/admin/orders/{receipt['order_ids'][0]}/cancel")
    assert cancelled.json()["status"] == "cancelled"
    assert cancelled.json()["events"][-1]["actor"] == "support"
    profile = (await buyer.get(f"{API}/sellers/{offer['seller_id']}")).json()
    assert profile["name"] == "Vendor 1" and profile["products"][0]["id"] == item["id"]


async def test_sellers_add_variants_to_their_own_products(market):
    item, _ = await ready(market)
    body = {"sku": "TEST-CPU-TRAY", "name": "Tray", "options": {"packaging": "Tray"}}
    path = f"{API}/seller/products/{item['id']}/variants"
    assert (await market["seller2"].post(path, json=body)).status_code == 404
    made = await market["seller1"].post(path, json=body)
    assert made.status_code == 201 and len(made.json()["variants"]) == 2
    assert (await market["seller1"].post(path, json=body)).status_code == 409


async def test_public_fit_check_and_budget_preview(clients, test_engine):
    with Session(test_engine) as db, db.begin():
        seed_demo(db)
    async with clients() as guest:

        async def ids(*slugs):
            return [
                (await guest.get(f"{API}/catalog/products/{slug}")).json()["id"]
                for slug in slugs
            ]

        async def check(*slugs, **extra):
            response = await guest.post(
                f"{API}/compatibility/check",
                json={"product_ids": await ids(*slugs), **extra},
            )
            assert response.status_code == 200, response.text
            return response.json()

        good = await check("demo-graphics-cards-02", "demo-cabinets-02")
        assert good["status"] == "compatible"
        long = await check("demo-graphics-cards-02", "demo-cabinets-06")
        assert long["status"] == "incompatible"
        clash = long["findings"][0]
        assert {
            value for item in clash["items"] for value in item["values"].values()
        } == {"325", "320"}
        # An odd-numbered board publishes no processor list, so stay unsure.
        unsure = await check("demo-processors-02", "demo-motherboards-01")
        assert unsure["status"] == "unknown" and unsure["findings"][0]["missing"]
        alone = await check("demo-chairs-01", "demo-tables-01", include_owned=True)
        assert alone["status"] == "not_checked"

        async def setup(budget, items, **extra):
            response = await guest.post(
                f"{API}/bundles/preview",
                json={"budget": budget, "items": items, **extra},
            )
            assert response.status_code == 200, response.text
            return response.json()

        pc = ("processors", "motherboards", "ram", "storage", "cabinets")
        parts = [
            {"category": name}
            for name in (*pc, "power-supplies", "cooling-systems", "chairs", "tables")
        ]
        monitor = (await ids("demo-monitors-02"))[0]
        items = [*parts, {"category": "monitors", "product_id": monitor}]
        result = await setup("80000", items)
        assert result["status"] == "feasible", result
        assert Decimal(result["cost"]) <= 80000 and len(result["lines"]) == 10
        assert result["checks"]["incompatible"] == result["checks"]["unknown"] == 0
        assert monitor in {line["product_id"] for line in result["lines"]}
        better = await setup("80000", items, priority="quality")
        assert Decimal(result["cost"]) <= Decimal(better["cost"]) <= 80000
        tight = await setup("20000", items)
        assert tight["status"] == "over_budget"
        assert Decimal(tight["short_by"]) == Decimal(tight["floor"]) - 20000
