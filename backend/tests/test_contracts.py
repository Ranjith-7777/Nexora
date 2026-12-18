from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexora.contracts.models import Contract
from nexora.twins.models import TwinJob
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market
from tests.test_missions import approved, call
from tests.test_twins import drain


def definition(listing, *, maximum="2000", mode="simulate_purchase"):
    return {
        "name": "Conditional purchase",
        "mode": mode,
        "spending_limit": "2000",
        "expires_at": (datetime.now(UTC) + timedelta(days=2)).isoformat(),
        "rules": [
            {"kind": "max_price", "listing_id": listing, "maximum": maximum},
            {"kind": "spend_cap", "maximum": "2000"},
        ],
    }


@pytest.mark.anyio
async def test_contract_dry_run_authorization_worker_execution_and_isolation(
    market, test_engine
):
    buyer, other = market["buyer1"], market["buyer2"]
    mission, path, purchase = await approved(market, two=False)
    listing = mission["versions"][0]["bundle"]["lines"][0]["listing_id"]
    base = f"{path}/contracts"
    contract = await call(buyer, "POST", base, definition(listing), expected=201)
    assert contract["state"] == "draft"
    assert (await other.get(base)).status_code == 404
    trial = await call(buyer, "GET", f"{base}/1/dry-run")
    assert trial["eligible"]
    drain(test_engine)
    assert not (await call(buyer, "GET", path))["orders"]
    assert (
        await buyer.post(
            f"{base}/1/authorize",
            json={
                "bundle_version": purchase["version"],
                "address_id": purchase["address_id"],
                "confirm": False,
            },
        )
    ).status_code == 422
    await call(
        buyer,
        "POST",
        f"{base}/1/authorize",
        {
            "bundle_version": purchase["version"],
            "address_id": purchase["address_id"],
            "confirm": True,
        },
    )
    drain(test_engine)
    rows = await call(buyer, "GET", base)
    assert rows[0]["state"] == "executed"
    assert rows[0]["evaluations"][0]["status"] == "executed"
    order = (await call(buyer, "GET", path))["orders"]
    assert len(order) == 1
    drain(test_engine)
    assert len((await call(buyer, "GET", path))["orders"]) == 1


@pytest.mark.anyio
async def test_contract_waits_and_revokes_policy_versions(market, test_engine):
    buyer = market["buyer1"]
    mission, path, purchase = await approved(market, two=False)
    listing = mission["versions"][0]["bundle"]["lines"][0]["listing_id"]
    base = f"{path}/contracts"
    first = await call(
        buyer, "POST", base, definition(listing, maximum="100"), expected=201
    )
    auth = {
        "bundle_version": purchase["version"],
        "address_id": purchase["address_id"],
        "confirm": True,
    }
    await call(buyer, "POST", f"{base}/{first['version']}/authorize", auth)
    drain(test_engine)
    row = (await call(buyer, "GET", base))[0]
    assert row["state"] == "active" and row["evaluations"][0]["status"] == "waiting"
    assert not (await call(buyer, "GET", path))["orders"]
    second = await call(
        buyer, "POST", base, definition(listing, mode="notify"), expected=201
    )
    await call(buyer, "POST", f"{base}/{second['version']}/authorize", auth)
    drain(test_engine)
    rows = await call(buyer, "GET", base)
    assert rows[0]["evaluations"][0]["status"] == "notification"
    assert rows[1]["state"] == "revoked"
    await call(buyer, "POST", f"{base}/2/revoke", {})
    assert (await call(buyer, "GET", base))[0]["state"] == "revoked"
    assert not (await call(buyer, "GET", path))["orders"]
    conflicting = definition(listing)
    conflicting["rules"].extend(
        [
            {"kind": "preferred_brand", "slot": 1, "manufacturer": "A"},
            {"kind": "preferred_brand", "slot": 1, "manufacturer": "B"},
        ]
    )
    assert (await buyer.post(base, json=conflicting)).status_code == 422


@pytest.mark.anyio
async def test_contract_expiry_and_reservation_condition(market, test_engine):
    buyer = market["buyer1"]
    mission, path, purchase = await approved(market, two=False)
    listing = mission["versions"][0]["bundle"]["lines"][0]["listing_id"]
    base = f"{path}/contracts"
    data = definition(listing)
    data["rules"].append(
        {"kind": "dependency_reserved", "listing_id": listing, "quantity": 1}
    )
    await call(buyer, "POST", base, data, expected=201)
    await call(
        buyer,
        "POST",
        f"{base}/1/authorize",
        {
            "bundle_version": purchase["version"],
            "address_id": purchase["address_id"],
            "confirm": True,
        },
    )
    drain(test_engine)
    assert (await call(buyer, "GET", base))[0]["evaluations"][0]["status"] == "waiting"
    with Session(test_engine) as db, db.begin():
        row = db.scalar(select(Contract).where(Contract.mission_id == mission["id"]))
        row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        db.add(
            TwinJob(
                mission_id=mission["id"],
                source_key="expiry-test",
                source_kind="ClockObservation",
            )
        )
    drain(test_engine)
    expired = (await call(buyer, "GET", base))[0]
    assert expired["state"] == "expired"
    assert expired["evaluations"][0]["status"] == "expired"
    assert not (await call(buyer, "GET", path))["orders"]
