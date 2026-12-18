from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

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
