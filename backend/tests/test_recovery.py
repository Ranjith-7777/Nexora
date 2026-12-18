import asyncio
from uuid import uuid4

import pytest

from tests.test_marketplace import clients as clients
from tests.test_marketplace import listing
from tests.test_marketplace import market as market
from tests.test_missions import approved, call
from tests.test_twins import drain


async def current(buyer, path):
    rows = await call(buyer, "GET", f"{path}/recovery")
    assert rows
    return rows[0]


@pytest.mark.anyio
async def test_stock_recovery_explicit_approval_and_idempotent_application(
    market, test_engine
):
    buyer, other = market["buyer1"], market["buyer2"]
    mission, path, purchase = await approved(market, two=False)
    product_id = mission["versions"][0]["bundle"]["selections"][0]["product_id"]
    primary = mission["versions"][0]["bundle"]["lines"][0]["listing_id"]
    catalogue = (
        await buyer.get(
            f"/api/v1/catalog/products/{mission['versions'][0]['bundle']['lines'][0]['slug']}"
        )
    ).json()
    alternative = await listing(market["seller2"], catalogue, price="1200.00", stock=2)
    await call(
        market["seller1"],
        "PUT",
        f"/api/v1/seller/listings/{primary}/inventory",
        {"stock": 0},
    )
    drain(test_engine)
    proposal = await current(buyer, path)
    assert proposal["state"] == "proposed", proposal
    assert proposal["result"]["bundles"][0]["selections"][0]["product_id"] == product_id
    assert (
        proposal["result"]["bundles"][0]["lines"][0]["listing_id"] == alternative["id"]
    )
    assert proposal["elapsed_ms"] < 3000
    base = f"{path}/recovery/{proposal['number']}"
    payload = {"idempotency_key": str(uuid4()), "address_id": purchase["address_id"]}
    assert (await other.get(f"{path}/recovery")).status_code == 404
    assert (await buyer.post(f"{base}/apply", json=payload)).status_code == 409
    assert (await call(buyer, "POST", f"{base}/approve", {"alternative": 1}))[
        "state"
    ] == "approved"
    result, simultaneous = await asyncio.gather(
        call(buyer, "POST", f"{base}/apply", payload),
        call(buyer, "POST", f"{base}/apply", payload),
    )
    assert result["state"] == "applied"
    assert simultaneous["checkout_id"] == result["checkout_id"]
    assert (await call(buyer, "POST", f"{base}/apply", payload))[
        "checkout_id"
    ] == result["checkout_id"]
    assert (
        await buyer.post(
            f"{base}/apply", json={**payload, "idempotency_key": str(uuid4())}
        )
    ).status_code == 409
    updated = await call(buyer, "GET", path)
    assert updated["budget_tracking"]["confirmed"] == "1200.00"
    assert len(updated["orders"]) == 1 and len(updated["versions"]) > len(
        mission["versions"]
    )
    assert (
        len(
            [event for event in updated["events"] if event["kind"] == "RecoveryApplied"]
        )
        == 1
    )


@pytest.mark.anyio
async def test_partial_fulfillment_recovery_preserves_delivered_order(
    market, test_engine
):
    buyer = market["buyer1"]
    mission, path, purchase = await approved(market)
    old = mission["versions"][0]["bundle"]
    table = next(
        line for line in old["lines"] if line["name"] == "Fixture reading desk"
    )
    catalogue = (await buyer.get(f"/api/v1/catalog/products/{table['slug']}")).json()
    replacement = await listing(market["seller1"], catalogue, price="1500.00", stock=3)
    placed = await call(buyer, "POST", f"{path}/purchase", purchase)
    orders = {order["seller"]: order["id"] for order in placed["mission"]["orders"]}
    chair_order = orders["Vendor 1"]
    table_order = orders["Vendor 2"]
    await call(
        market["seller1"],
        "POST",
        f"/api/v1/seller/orders/{chair_order}/transition",
        {"action": "ship", "carrier": "Recovery demo", "tracking_number": "REC-CHAIR"},
    )
    await call(
        market["seller1"],
        "POST",
        f"/api/v1/seller/orders/{chair_order}/transition",
        {"action": "deliver"},
    )
    await call(
        market["seller2"],
        "POST",
        f"/api/v1/seller/orders/{table_order}/transition",
        {"action": "cancel"},
    )
    await call(
        market["seller2"],
        "PUT",
        f"/api/v1/seller/listings/{table['listing_id']}/inventory",
        {"stock": 0},
    )
    drain(test_engine)
    proposal = await current(buyer, path)
    assert proposal["state"] == "proposed", proposal
    candidate = proposal["result"]["bundles"][0]
    assert (
        candidate["preserved_slots"] == [1] and candidate["selections"][0]["slot"] == 2
    )
    assert candidate["lines"][0]["listing_id"] == replacement["id"]
    base = f"{path}/recovery/{proposal['number']}"
    await call(buyer, "POST", f"{base}/approve", {"alternative": 1})
    await call(
        buyer,
        "POST",
        f"{base}/apply",
        {"idempotency_key": str(uuid4()), "address_id": purchase["address_id"]},
    )
    after = await call(buyer, "GET", path)
    assert after["state"] == "PARTIALLY_FULFILLED"
    assert (
        after["budget_tracking"]["confirmed"] == "2500.00"
        and after["budget_tracking"]["refunds"] == "1300.00"
    )
    assert after["progress"][0]["status"] == "fulfilled"
    assert len(after["orders"]) == 3
    newest = next(
        order["id"]
        for order in after["orders"]
        if order["id"] not in {chair_order, table_order}
    )
    await call(
        market["seller1"],
        "POST",
        f"/api/v1/seller/orders/{newest}/transition",
        {"action": "ship", "carrier": "Recovery demo", "tracking_number": "REC-TABLE"},
    )
    await call(
        market["seller1"],
        "POST",
        f"/api/v1/seller/orders/{newest}/transition",
        {"action": "deliver"},
    )
    assert (await call(buyer, "GET", path))["state"] == "FULFILLED"


@pytest.mark.anyio
async def test_no_alternative_and_stale_proposal(market, test_engine):
    buyer = market["buyer1"]
    mission, path, purchase = await approved(market, two=False)
    line = mission["versions"][0]["bundle"]["lines"][0]
    primary = line["listing_id"]
    await call(
        market["seller1"],
        "PUT",
        f"/api/v1/seller/listings/{primary}/inventory",
        {"stock": 0},
    )
    drain(test_engine)
    unavailable = await current(buyer, path)
    assert unavailable["state"] == "unavailable"
    assert not unavailable["result"]["bundles"]
    catalogue = (await buyer.get(f"/api/v1/catalog/products/{line['slug']}")).json()
    alternate = await listing(market["seller2"], catalogue, price="1200", stock=2)
    drain(test_engine)
    proposal = await current(buyer, path)
    assert proposal["state"] == "proposed"
    base = f"{path}/recovery/{proposal['number']}"
    await call(buyer, "POST", f"{base}/approve", {"alternative": 1})
    await call(
        market["seller2"],
        "PUT",
        f"/api/v1/seller/listings/{alternate['id']}/inventory",
        {"stock": 0},
    )
    assert (
        await buyer.post(
            f"{base}/apply",
            json={
                "address_id": purchase["address_id"],
                "idempotency_key": str(uuid4()),
            },
        )
    ).status_code == 409
    drain(test_engine)
    assert not (await current(buyer, path))["result"]["bundles"]
