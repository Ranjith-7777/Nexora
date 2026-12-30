import asyncio
from contextlib import AsyncExitStack
from datetime import UTC, datetime, timedelta
from threading import Barrier
from time import sleep
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from nexora.catalog import service as catalog
from nexora.catalog.demo import seed_demo
from nexora.catalog.inventory import reserve_stock, settle_reservations
from nexora.catalog.models import (
    Inventory,
    InventoryReservation,
    Product,
    ProductImage,
    SellerListing,
)
from nexora.catalog.schemas import ListingInput
from nexora.commerce.models import Checkout, Order
from nexora.identity.models import RoleName, SellerProfile
from nexora.identity.schemas import Registration
from nexora.identity.service import create_user
from tests.test_identity import ADDRESS, PASSWORD, login, register
from tests.test_identity import clients as clients

API = "/api/v1"
PRODUCT = {
    "name": "Fixture Ryzen Workstation CPU",
    "sku": "TEST-CPU-100",
    "category": "processors",
    "description": "Test fixture processor for the Nexora catalogue.",
    "attributes": {"socket": "AM5", "cores": "8", "boost_ghz": "5.2", "power_w": "65"},
}
pytestmark = pytest.mark.anyio


@pytest.fixture
async def market(clients, test_engine):
    with Session(test_engine) as db, db.begin():
        admin = create_user(
            db,
            Registration(
                email="admin@example.com", display_name="Operator", password=PASSWORD
            ),
            RoleName.ADMIN,
        )
        for index in (1, 2):
            user = create_user(
                db,
                Registration(
                    email=f"seller{index}@example.com",
                    display_name=f"Vendor {index}",
                    password=PASSWORD,
                ),
                RoleName.SELLER,
            )
            db.add(
                SellerProfile(
                    user_id=user.id,
                    business_name=f"Vendor {index}",
                    description="Fixture",
                    status="approved",
                    approved_at=datetime.now(UTC),
                    approved_by=admin.id,
                )
            )
    async with AsyncExitStack() as stack:
        connected = {}
        for role in ("admin", "seller1", "seller2", "buyer1", "buyer2"):
            client = await stack.enter_async_context(clients())
            email = f"{role}@example.com"
            if role.startswith("buyer"):
                assert (await register(client, email)).status_code == 201
            assert (await login(client, email)).status_code == 200
            connected[role] = client
        yield connected


async def product(market, **changes):
    result = await market["seller1"].post(
        f"{API}/seller/products", json={**PRODUCT, **changes}
    )
    assert result.status_code == 201, result.text
    return result.json()


async def approve(market, item):
    result = await market["admin"].put(
        f"{API}/admin/catalog/{item['id']}/review", json={"decision": "approved"}
    )
    assert result.status_code == 200, result.text


async def listing(client, item, *, price="1234.50", stock=4, days=4):
    result = await client.post(
        f"{API}/seller/listings",
        json={
            "variant_id": item["variants"][0]["id"],
            "unit_price": price,
            "stock": stock,
            "delivery_days": days,
        },
    )
    assert result.status_code == 201, result.text
    return result.json()


async def prepare(client, offer, count=1):
    address = await client.post(f"{API}/account/addresses", json=ADDRESS)
    assert address.status_code == 201, address.text
    cart = await client.put(f"{API}/cart/items/{offer['id']}", json={"quantity": count})
    assert cart.status_code == 200, cart.text
    return {
        "address_id": address.json()["id"],
        "quote": cart.json()["quote"],
        "simulation": "success",
        "idempotency_key": str(uuid4()),
    }


async def test_product_review_listing_ownership_and_filters(market):
    seller, other, buyer = (market[key] for key in ("seller1", "seller2", "buyer1"))
    invalid = await seller.post(
        f"{API}/seller/products", json={**PRODUCT, "attributes": {"socket": "AM5"}}
    )
    assert invalid.status_code == 422
    item = await product(market)
    assert (
        await buyer.get(f"{API}/catalog/products/{item['slug']}")
    ).status_code == 404
    assert (
        await other.post(
            f"{API}/seller/listings",
            json={
                "variant_id": item["variants"][0]["id"],
                "unit_price": "100.00",
                "delivery_days": 2,
                "stock": 3,
            },
        )
    ).status_code == 404
    assert (
        await other.put(
            f"{API}/seller/products/{item['id']}/images", json={"images": []}
        )
    ).status_code == 404
    assert (
        await buyer.put(
            f"{API}/admin/catalog/{item['id']}/review", json={"decision": "approved"}
        )
    ).status_code == 403
    await approve(market, item)
    first = await listing(seller, item)
    second = await listing(other, item, price="850.00", stock=0, days=7)
    second_product = await product(
        market, sku="TEST-CPU-200", name="Alternative Workstation CPU"
    )
    await approve(market, second_product)
    await listing(seller, second_product, price="1600.00")
    assert (
        await other.put(
            f"{API}/seller/listings/{first['id']}/inventory", json={"stock": 0}
        )
    ).status_code == 404
    assert (
        await other.put(
            f"{API}/seller/listings/{first['id']}",
            json={
                "unit_price": "100.00",
                "delivery_days": 1,
                "active": False,
            },
        )
    ).status_code == 404
    assert (
        await seller.put(
            f"{API}/seller/listings/{first['id']}/inventory", json={"stock": -1}
        )
    ).status_code == 422
    detail = (await buyer.get(f"{API}/catalog/products/{item['slug']}")).json()
    assert [entry["id"] for entry in detail["offers"]] == [second["id"], first["id"]]
    assert "on_hand" not in detail["offers"][0]
    filters = {
        "category": "processors",
        "attribute": "socket:am5",
        "q": "Workstation",
        "minimum": "900",
        "available": "true",
        "sort": "price_asc",
        "size": 1,
    }
    page1 = (await buyer.get(f"{API}/catalog/products", params=filters)).json()
    page2 = (
        await buyer.get(f"{API}/catalog/products", params={**filters, "page": 2})
    ).json()
    assert page1["total"] == 2 and page1["items"][0]["from_price"] == "1234.50"
    assert page2["items"][0]["id"] == second_product["id"]
    assert (
        await buyer.get(
            f"{API}/catalog/products", params={**filters, "maximum": "1200"}
        )
    ).json()["total"] == 0
    updated = await seller.put(
        f"{API}/seller/listings/{first['id']}",
        json={
            "unit_price": "1111.00",
            "delivery_days": 2,
            "active": False,
        },
    )
    assert updated.json()["active"] is False
    assert (
        len(
            (await buyer.get(f"{API}/catalog/products/{item['slug']}")).json()["offers"]
        )
        == 1
    )
    images = [
        {"url": "https://images.example.com/fixture-cpu.jpg", "alt_text": "Fixture CPU"}
    ]
    revised = await seller.put(
        f"{API}/seller/products/{item['id']}/images", json={"images": images}
    )
    assert revised.status_code == 200, revised.text
    assert revised.json()["status"] == "pending"
    assert (
        await buyer.get(f"{API}/catalog/products/{item['slug']}")
    ).status_code == 404
    await approve(market, item)
    assert (await buyer.get(f"{API}/catalog/products/{item['slug']}")).json()[
        "images"
    ] == images


async def test_cart_quote_checkout_replay_and_order_transitions(market, test_engine):
    seller, buyer, other = (market[key] for key in ("seller1", "buyer1", "buyer2"))
    item = await product(market)
    await approve(market, item)
    offer = await listing(seller, item)
    alternate = await listing(market["seller2"], item, price="1000.00", stock=2)
    data = await prepare(buyer, offer, 2)
    cart = (await buyer.get(f"{API}/cart")).json()
    assert (
        cart["total"] == "2469.00" and cart["delivery_charge"] == cart["tax"] == "0.00"
    )
    assert (
        await buyer.put(f"{API}/cart/items/{alternate['id']}", json={"quantity": 1})
    ).json()["total"] == "3469.00"
    assert (await buyer.delete(f"{API}/cart/items/{alternate['id']}")).json()[
        "total"
    ] == "2469.00"
    await seller.put(
        f"{API}/seller/listings/{offer['id']}",
        json={"unit_price": "1500", "delivery_days": 2, "active": True},
    )
    assert (await buyer.post(f"{API}/checkout", json=data)).status_code == 409
    assert (
        await buyer.put(f"{API}/cart/items/{offer['id']}", json={"quantity": 1})
    ).json()["total"] == "1500.00"
    await buyer.put(f"{API}/cart/items/{alternate['id']}", json={"quantity": 1})
    data["quote"] = (await buyer.get(f"{API}/cart")).json()["quote"]
    first, retry = await asyncio.gather(
        buyer.post(f"{API}/checkout", json=data),
        buyer.post(f"{API}/checkout", json=data),
    )
    assert first.status_code == retry.status_code == 200, (first.text, retry.text)
    assert first.json() == retry.json() and first.json()["status"] == "succeeded"
    assert len(first.json()["order_ids"]) == 2
    assert (
        await buyer.post(f"{API}/checkout", json={**data, "simulation": "failure"})
    ).status_code == 409
    assert (await buyer.get(f"{API}/cart")).json()["lines"] == []
    order = next(
        order
        for order in (await buyer.get(f"{API}/orders")).json()["items"]
        if order["seller"] == "Vendor 1"
    )
    order_id = order["id"]
    await seller.put(
        f"{API}/seller/listings/{offer['id']}",
        json={"unit_price": "1600", "delivery_days": 5, "active": True},
    )
    assert (await buyer.get(f"{API}/orders/{order_id}")).json()["items"][0][
        "unit_price"
    ] == "1500.00"
    assert (await other.get(f"{API}/orders/{order_id}")).status_code == 404
    assert (await other.post(f"{API}/orders/{order_id}/cancel")).status_code == 404
    assert (
        await market["seller2"].get(f"{API}/seller/orders/{order_id}")
    ).status_code == 404
    action = f"{API}/seller/orders/{order_id}/transition"
    assert (await seller.post(action, json={"action": "deliver"})).status_code == 409
    assert (
        await seller.post(
            action,
            json={
                "action": "ship",
                "carrier": "Test Carrier",
                "tracking_number": "TRACK123",
            },
        )
    ).json()["status"] == "shipped"
    assert (await buyer.post(f"{API}/orders/{order_id}/cancel")).status_code == 409
    assert (await seller.post(action, json={"action": "deliver"})).json()[
        "status"
    ] == "fulfilled"
    alternate_order = next(
        order
        for order in (await buyer.get(f"{API}/orders")).json()["items"]
        if order["seller"] == "Vendor 2"
    )
    cancelled = await buyer.post(f"{API}/orders/{alternate_order['id']}/cancel")
    assert cancelled.json()["payments"][0]["status"] == "reversed"
    assert (
        await buyer.post(f"{API}/orders/{alternate_order['id']}/cancel")
    ).status_code == 409
    with Session(test_engine) as db:
        assert db.get(Inventory, UUID(offer["id"])).on_hand == 3
        assert db.get(Inventory, UUID(alternate["id"])).on_hand == 2
        assert db.scalar(select(func.count()).select_from(Checkout)) == 1


async def test_declined_payment_releases_stock_and_competing_buyers_get_one_order(
    market, test_engine
):
    item = await product(market)
    await approve(market, item)
    offer = await listing(market["seller1"], item, stock=1)
    buyer1, buyer2 = market["buyer1"], market["buyer2"]
    one, two = await prepare(buyer1, offer), await prepare(buyer2, offer)
    failure = {**one, "simulation": "failure", "idempotency_key": str(uuid4())}
    response = await buyer1.post(f"{API}/checkout", json=failure)
    assert response.json()["status"] == "declined" and not response.json()["order_ids"]
    assert (
        await buyer1.post(f"{API}/checkout", json=failure)
    ).json() == response.json()
    assert (await buyer1.get(f"{API}/cart")).json()["checkout_available"]
    with Session(test_engine) as db:
        assert db.get(Inventory, UUID(offer["id"])).on_hand == 1
        assert db.scalar(select(InventoryReservation.state)) == "released"
        assert db.scalar(select(func.count()).select_from(Order)) == 0
    responses = await asyncio.gather(
        buyer1.post(f"{API}/checkout", json=one),
        buyer2.post(f"{API}/checkout", json=two),
    )
    assert sorted(result.status_code for result in responses) == [200, 409]
    with Session(test_engine) as db:
        assert db.get(Inventory, UUID(offer["id"])).on_hand == 0
        assert db.scalar(select(func.count()).select_from(Order)) == 1


async def test_reservation_expiry_and_seller_inventory_guard(market, test_engine):
    item = await product(market)
    await approve(market, item)
    offer = await listing(market["seller1"], item, stock=1)
    listing_id = UUID(offer["id"])
    buyer = UUID((await market["buyer1"].get(f"{API}/auth/me")).json()["id"])
    with Session(test_engine) as db, db.begin():
        reserve_stock(db, buyer, {listing_id: 1})
    seller = market["seller1"]
    assert (
        await seller.put(
            f"{API}/seller/listings/{listing_id}/inventory", json={"stock": 0}
        )
    ).status_code == 409
    detail = (
        await market["buyer1"].get(f"{API}/catalog/products/{item['slug']}")
    ).json()
    assert detail["offers"][0]["available"] == 0
    now = datetime.now(UTC)
    with test_engine.begin() as db:
        db.execute(
            update(InventoryReservation).values(
                created_at=now - timedelta(minutes=20),
                expires_at=now - timedelta(minutes=10),
            )
        )
    with Session(test_engine) as db, db.begin():
        holds = reserve_stock(db, buyer, {listing_id: 1})
        settle_reservations(db, holds, consume=False)
    adjusted = await seller.put(
        f"{API}/seller/listings/{listing_id}/inventory", json={"stock": 3}
    )
    assert adjusted.json()["available"] == 3 and adjusted.json()["reserved"] == 0
    with Session(test_engine) as db:
        assert set(db.scalars(select(InventoryReservation.state))) == {
            "expired",
            "released",
        }


async def test_concurrent_stock_holds_serialize_at_the_inventory_row(
    market, test_engine
):
    item = await product(market)
    await approve(market, item)
    offer = await listing(market["seller1"], item, stock=1)
    listing_id = UUID(offer["id"])
    buyers = [
        UUID((await market[key].get(f"{API}/auth/me")).json()["id"])
        for key in ("buyer1", "buyer2")
    ]
    barrier = Barrier(2, timeout=5)

    def allocate(buyer):
        barrier.wait()
        try:
            with Session(test_engine) as db, db.begin():
                reserve_stock(db, buyer, {listing_id: 1})
            return 201
        except HTTPException as error:
            return error.status_code

    statuses = await asyncio.gather(
        *(asyncio.to_thread(allocate, buyer) for buyer in buyers)
    )
    assert sorted(statuses) == [201, 409]
    with Session(test_engine) as db:
        assert db.get(Inventory, listing_id).on_hand == 1
        assert db.scalar(select(func.count()).select_from(InventoryReservation)) == 1


async def test_demo_catalogue_is_reproducible(clients, test_engine):
    with Session(test_engine) as db, db.begin():
        assert seed_demo(db) == {"pc": 100, "home": 108, "sellers": 5}
        assert seed_demo(db) == {"pc": 100, "home": 108, "sellers": 5}
    with Session(test_engine) as db:
        assert (
            db.scalar(
                select(func.count()).select_from(Product).where(Product.synthetic)
            )
            == 208
        )
        assert (
            db.scalar(
                select(func.count())
                .select_from(SellerProfile)
                .where(SellerProfile.synthetic)
            )
            == 5
        )
        assert db.scalar(select(func.count()).select_from(SellerListing)) == 312
        assert db.scalar(select(func.count()).select_from(ProductImage)) == 210


async def test_create_listing_waits_for_concurrent_product_rejection(
    market, test_engine
):
    item = await product(market)
    await approve(market, item)
    product_id = UUID(item["id"])
    variant_id = UUID(item["variants"][0]["id"])
    seller2_user_id = UUID((await market["seller2"].get(f"{API}/auth/me")).json()["id"])
    barrier = Barrier(2, timeout=5)

    def admin_reject():
        with Session(test_engine) as db, db.begin():
            row = db.get(Product, product_id, with_for_update=True)
            barrier.wait()
            sleep(0.15)
            row.status = "rejected"

    def seller_create():
        barrier.wait()
        try:
            with Session(test_engine) as db, db.begin():
                seller2 = db.scalar(
                    select(SellerProfile).where(
                        SellerProfile.user_id == seller2_user_id
                    )
                )
                catalog.create_listing(
                    db,
                    seller2,
                    ListingInput(
                        variant_id=variant_id,
                        unit_price="999.00",
                        delivery_days=3,
                        stock=5,
                    ),
                )
            return 201
        except HTTPException as error:
            return error.status_code

    _, status = await asyncio.gather(
        asyncio.to_thread(admin_reject), asyncio.to_thread(seller_create)
    )
    assert status == 404
    with Session(test_engine) as db:
        assert db.get(Product, product_id).status == "rejected"
        assert (
            db.scalar(
                select(func.count())
                .select_from(SellerListing)
                .where(SellerListing.variant_id == variant_id)
            )
            == 0
        )
