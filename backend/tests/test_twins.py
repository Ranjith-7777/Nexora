from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexora.twins import service
from nexora.twins.models import TwinJob, TwinRevision
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market
from tests.test_missions import approved, call


def drain(engine):
    for _ in range(100):
        with Session(engine) as db, db.begin():
            if not service.consume_one(db):
                return
    raise AssertionError("Twin queue did not drain")


@pytest.mark.anyio
async def test_twin_observes_stock_price_and_orders(market, test_engine):
    buyer, other = market["buyer1"], market["buyer2"]
    mission, path, purchase = await approved(market, two=False)
    twin = f"{path}/twin"
    assert (await other.get(twin)).status_code == 404
    assert (await call(buyer, "GET", twin))["status"] == "syncing"
    drain(test_engine)
    initial = (await call(buyer, "GET", twin))["current"]
    assert initial["snapshot"]["state"] == "APPROVED"
    assert initial["snapshot"]["items"][0]["observation"]["unit_price"] == "1000.00"
    listing = initial["snapshot"]["items"][0]["listing_id"]
    seller = market["seller1"]
    await call(
        seller, "PUT", f"/api/v1/seller/listings/{listing}/inventory", {"stock": 0}
    )
    drain(test_engine)
    changed = (await call(buyer, "GET", twin))["current"]
    assert changed["number"] > initial["number"]
    assert "out_of_stock" in {r["code"] for r in changed["snapshot"]["risks"]}
    assert (
        await call(buyer, "GET", f"{twin}/revisions/{initial['number']}")
    ) == initial
    comparison = await call(
        buyer,
        "GET",
        f"{twin}/compare?previous={initial['number']}&current={changed['number']}",
    )
    assert {"items", "risks"} <= {row["field"] for row in comparison["changes"]}
    await call(
        seller, "PUT", f"/api/v1/seller/listings/{listing}/inventory", {"stock": 5}
    )
    await call(
        seller,
        "PUT",
        f"/api/v1/seller/listings/{listing}",
        {"unit_price": "1200", "delivery_days": 3, "active": True},
    )
    drain(test_engine)
    assert "price_increased" in {
        r["code"]
        for r in (await call(buyer, "GET", twin))["current"]["snapshot"]["risks"]
    }
    await call(
        seller,
        "PUT",
        f"/api/v1/seller/listings/{listing}",
        {"unit_price": "1000", "delivery_days": 3, "active": True},
    )
    result = await call(buyer, "POST", f"{path}/purchase", purchase)
    order = result["checkout"]["order_ids"][0]
    drain(test_engine)
    purchased = (await call(buyer, "GET", twin))["current"]["snapshot"]
    assert (
        purchased["items"][0]["status"] == "ordered"
        and purchased["budget"]["confirmed"] == "1000.00"
    )
    await call(
        seller,
        "POST",
        f"/api/v1/seller/orders/{order}/transition",
        {"action": "ship", "carrier": "Twin carrier", "tracking_number": "TWIN-001"},
    )
    await call(
        seller,
        "POST",
        f"/api/v1/seller/orders/{order}/transition",
        {"action": "deliver"},
    )
    drain(test_engine)
    delivered = (await call(buyer, "GET", twin))["current"]["snapshot"]
    assert (
        delivered["state"] == "FULFILLED"
        and delivered["items"][0]["status"] == "fulfilled"
    )
    assert not delivered["risks"]


@pytest.mark.anyio
async def test_queue_rollback_retry_duplicate_and_restart(
    market, test_engine, monkeypatch
):
    mission, path, _ = await approved(market, two=False)
    drain(test_engine)
    with Session(test_engine) as db, db.begin():
        before = db.scalar(select(func.count()).select_from(TwinRevision))
        db.add(
            TwinJob(
                mission_id=mission["id"], source_key="test-failure", source_kind="test"
            )
        )
    original = service.project

    def failure(*args):
        raise RuntimeError("fixture")

    monkeypatch.setattr(service, "project", failure)
    with Session(test_engine) as db, db.begin():
        assert service.consume_one(db)
    with Session(test_engine) as db, db.begin():
        job = db.scalar(select(TwinJob).where(TwinJob.source_key == "test-failure"))
        assert (
            job.attempts == 1
            and job.status == "pending"
            and job.error_kind == "RuntimeError"
        )
        assert db.scalar(select(func.count()).select_from(TwinRevision)) == before
        job.available_at = datetime.now(UTC) - timedelta(seconds=1)
    monkeypatch.setattr(service, "project", original)
    # Simulate a worker disappearing after handling the job but before commit.
    with Session(test_engine) as db:
        assert service.consume_one(db)
        db.rollback()
    with Session(test_engine) as db:
        assert (
            db.scalar(
                select(TwinJob).where(TwinJob.source_key == "test-failure")
            ).status
            == "pending"
        )
    drain(test_engine)
    with Session(test_engine) as db, db.begin():
        assert (
            db.scalar(
                select(TwinJob).where(TwinJob.source_key == "test-failure")
            ).status
            == "processed"
        )
        assert db.scalar(select(func.count()).select_from(TwinRevision)) == before
        service.enqueue_clock(db)
        service.enqueue_clock(db)
    drain(test_engine)
    with Session(test_engine) as db:
        assert db.scalar(select(func.count()).select_from(TwinRevision)) == before
    assert (await call(market["buyer1"], "GET", f"{path}/twin"))[
        "status"
    ] == "synchronized"
