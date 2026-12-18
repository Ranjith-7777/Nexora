import asyncio
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexora.catalog.models import Inventory
from nexora.commerce import service as commerce
from nexora.commerce.models import Order, Payment
from nexora.commerce.schemas import OrderAction
from nexora.identity.models import SellerProfile
from nexora.missions.models import Mission
from nexora.sourcing import service as sourcing
from nexora.sourcing.models import Composition
from tests.test_identity import ADDRESS
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market
from tests.test_missions import call, draft, offers


@pytest.mark.anyio
async def test_sourcing_composes_seller_offers_and_retries_checkout(market):
    buyer, other = market["buyer1"], market["buyer2"]
    chair, table, chair_offer, table_offer = await offers(market)
    data = draft()
    data["requirements"]["slots"][0]["product_id"] = chair["id"]
    data["requirements"]["slots"].append(
        {
            "category": "tables",
            "product_id": table["id"],
            "placement": {"x_cm": 180, "y_cm": 0},
        }
    )
    mission = await call(buyer, "POST", "/api/v1/missions", data, expected=201)
    path = f"/api/v1/missions/{mission['id']}"
    expiry = (datetime.now(UTC) + timedelta(days=2)).isoformat()
    bid_expiry = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    request = await call(
        buyer,
        "POST",
        f"{path}/sourcing",
        {"title": "Reading room offers", "expires_at": expiry},
        expected=201,
    )
    request_path = f"/api/v1/sourcing/{request['id']}"
    seller_path = f"/api/v1/seller/sourcing/{request['id']}"
    await call(other, "GET", request_path, expected=404)
    seller_view = await call(market["seller1"], "GET", seller_path)
    assert "mission_id" not in seller_view
    payload = {
        "expires_at": bid_expiry,
        "lines": [{"slot": 2, "listing_id": table_offer["id"]}],
    }
    await call(market["seller1"], "POST", f"{seller_path}/bids", payload, expected=422)
    table_bid = await call(
        market["seller2"], "POST", f"{seller_path}/bids", payload, expected=201
    )
    chair_bid = await call(
        market["seller1"],
        "POST",
        f"{seller_path}/bids",
        {
            "expires_at": bid_expiry,
            "lines": [{"slot": 1, "listing_id": chair_offer["id"]}],
        },
        expected=201,
    )
    assert len((await call(market["seller1"], "GET", seller_path))["bids"]) == 1
    result = await call(
        buyer,
        "POST",
        f"{request_path}/compose",
        {"bid_ids": [chair_bid["id"], table_bid["id"]]},
    )
    assert result["compositions"]
    composition = result["compositions"][0]
    assert composition["bundle"]["vendor_count"] == 2
    compose_path = f"{request_path}/compositions/{composition['id']}"
    accepted = await call(buyer, "POST", f"{compose_path}/accept", {"confirm": True})
    assert accepted["state"] == "accepted"
    addr = await call(buyer, "POST", "/api/v1/account/addresses", ADDRESS, expected=201)
    purchase = {"address_id": addr["id"], "key": str(uuid4()), "simulation": "failure"}
    decline = await call(buyer, "POST", f"{compose_path}/purchase", purchase)
    assert decline["status"] == "failed" and decline["details"]["status"] == "declined"
    assert await call(buyer, "POST", f"{compose_path}/purchase", purchase) == decline
    purchase.update(key=str(uuid4()), simulation="success")
    success = await call(buyer, "POST", f"{compose_path}/purchase", purchase)
    assert (
        success["status"] == "confirmed" and len(success["details"]["order_ids"]) == 2
    )
    assert await call(buyer, "POST", f"{compose_path}/purchase", purchase) == success
    result = await call(buyer, "POST", f"{compose_path}/compensate", {"confirm": True})
    assert result["state"] == "compensated"
    assert {order["status"] for order in result["orders"]} == {"cancelled"}


async def _sourced_order_setup(market, chair, table, chair_offer, table_offer, addr):
    buyer = market["buyer1"]
    data = draft()
    data["requirements"]["slots"][0]["product_id"] = chair["id"]
    data["requirements"]["slots"].append(
        {
            "category": "tables",
            "product_id": table["id"],
            "placement": {"x_cm": 180, "y_cm": 0},
        }
    )
    mission = await call(buyer, "POST", "/api/v1/missions", data, expected=201)
    path = f"/api/v1/missions/{mission['id']}"
    expiry = (datetime.now(UTC) + timedelta(days=2)).isoformat()
    bid_expiry = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    request = await call(
        buyer,
        "POST",
        f"{path}/sourcing",
        {"title": "Concurrent sourcing check", "expires_at": expiry},
        expected=201,
    )
    request_path = f"/api/v1/sourcing/{request['id']}"
    seller_path = f"/api/v1/seller/sourcing/{request['id']}"
    chair_bid = await call(
        market["seller1"],
        "POST",
        f"{seller_path}/bids",
        {
            "expires_at": bid_expiry,
            "lines": [{"slot": 1, "listing_id": chair_offer["id"]}],
        },
        expected=201,
    )
    table_bid = await call(
        market["seller2"],
        "POST",
        f"{seller_path}/bids",
        {
            "expires_at": bid_expiry,
            "lines": [{"slot": 2, "listing_id": table_offer["id"]}],
        },
        expected=201,
    )
    composed = await call(
        buyer,
        "POST",
        f"{request_path}/compose",
        {"bid_ids": [chair_bid["id"], table_bid["id"]]},
    )
    composition = composed["compositions"][0]
    compose_path = f"{request_path}/compositions/{composition['id']}"
    await call(buyer, "POST", f"{compose_path}/accept", {"confirm": True})
    confirmed = await call(
        buyer,
        "POST",
        f"{compose_path}/purchase",
        {"address_id": addr["id"], "key": str(uuid4()), "simulation": "success"},
    )
    assert confirmed["status"] == "confirmed"
    return (
        UUID(mission["id"]),
        UUID(request["id"]),
        UUID(composition["id"]),
        [UUID(oid) for oid in confirmed["details"]["order_ids"]],
    )


@pytest.mark.anyio
async def test_concurrent_compensation_and_seller_fulfillment_are_deadlock_free(
    market, test_engine
):
    buyer = market["buyer1"]
    chair, table, chair_offer, table_offer = await offers(market)
    addr = await call(buyer, "POST", "/api/v1/account/addresses", ADDRESS, expected=201)
    buyer_id = UUID((await buyer.get("/api/v1/auth/me")).json()["id"])
    seller1_user_id = UUID(
        (await market["seller1"].get("/api/v1/auth/me")).json()["id"]
    )
    with Session(test_engine) as db:
        seller1_id = db.scalar(
            select(SellerProfile.id).where(SellerProfile.user_id == seller1_user_id)
        )

    mission_id, request_id, composition_id, order_ids = await _sourced_order_setup(
        market, chair, table, chair_offer, table_offer, addr
    )
    with Session(test_engine) as db:
        seller1_order_id = db.scalar(
            select(Order.id).where(
                Order.id.in_(order_ids), Order.seller_id == seller1_id
            )
        )
        seller2_order_id = next(oid for oid in order_ids if oid != seller1_order_id)

    barrier = Barrier(2, timeout=5)

    def run_compensate():
        barrier.wait()
        try:
            with Session(test_engine) as db, db.begin():
                mission, row = sourcing.buyer_request(
                    db, buyer_id, request_id, write=True
                )
                item = sourcing.composition_for(db, row, composition_id, lock=True)
                sourcing.compensate(db, mission, item)
            return 200
        except HTTPException as error:
            return error.status_code

    def run_seller_action(order_id, action: OrderAction):
        barrier.wait()
        try:
            with Session(test_engine) as db, db.begin():
                order = commerce.find_order(
                    db, order_id, seller_id=seller1_id, lock=True
                )
                commerce.transition(db, order, action, seller1_user_id)
            return 200
        except HTTPException as error:
            return error.status_code

    comp_status, ship_status = await asyncio.gather(
        asyncio.to_thread(run_compensate),
        asyncio.to_thread(
            run_seller_action,
            seller1_order_id,
            OrderAction(
                action="ship",
                carrier="Fixture Express",
                tracking_number="CONC-SHIP-01",
            ),
        ),
    )
    assert comp_status == 200
    assert ship_status in {200, 409}
    with Session(test_engine) as db:
        order1 = db.get(Order, seller1_order_id)
        order2 = db.get(Order, seller2_order_id)
        comp = db.get(Composition, composition_id)
        mission = db.get(Mission, mission_id)
        chair_stock = db.get(Inventory, UUID(chair_offer["id"])).on_hand
        table_stock = db.get(Inventory, UUID(table_offer["id"])).on_hand
        assert order2.status == "cancelled"
        assert table_stock == 7
        if ship_status == 200:
            assert order1.status == "shipped"
            assert comp.state == "at_risk"
            assert mission.state == "AT_RISK"
            assert chair_stock == 6
        else:
            assert order1.status == "cancelled"
            assert comp.state == "compensated"
            assert mission.state == "AT_RISK"
            assert chair_stock == 7

    # Also verify concurrent buyer compensation and seller cancellation never double-refunds.
    mission2_id, request2_id, comp2_id, order2_ids = await _sourced_order_setup(
        market, chair, table, chair_offer, table_offer, addr
    )
    with Session(test_engine) as db:
        s1_order2 = db.scalar(
            select(Order.id).where(
                Order.id.in_(order2_ids), Order.seller_id == seller1_id
            )
        )
        expected_chair_stock = db.get(Inventory, UUID(chair_offer["id"])).on_hand + 1
        expected_table_stock = db.get(Inventory, UUID(table_offer["id"])).on_hand + 1

    barrier = Barrier(2, timeout=5)

    def run_compensate_second():
        barrier.wait()
        try:
            with Session(test_engine) as db, db.begin():
                mission, row = sourcing.buyer_request(
                    db, buyer_id, request2_id, write=True
                )
                item = sourcing.composition_for(db, row, comp2_id, lock=True)
                sourcing.compensate(db, mission, item)
            return 200
        except HTTPException as error:
            return error.status_code

    comp2_status, cancel2_status = await asyncio.gather(
        asyncio.to_thread(run_compensate_second),
        asyncio.to_thread(run_seller_action, s1_order2, OrderAction(action="cancel")),
    )
    assert comp2_status == 200
    assert cancel2_status in {200, 409}
    with Session(test_engine) as db:
        assert {db.get(Order, oid).status for oid in order2_ids} == {"cancelled"}
        assert {
            payment.status
            for payment in db.scalars(
                select(Payment).where(Payment.order_id.in_(order2_ids))
            )
        } == {"reversed"}
        assert db.get(Composition, comp2_id).state == "compensated"
        assert db.get(Mission, mission2_id).state == "AT_RISK"
        assert (
            db.get(Inventory, UUID(chair_offer["id"])).on_hand == expected_chair_stock
        )
        assert (
            db.get(Inventory, UUID(table_offer["id"])).on_hand == expected_table_stock
        )
