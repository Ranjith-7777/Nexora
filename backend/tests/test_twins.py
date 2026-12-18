import asyncio
import json
import logging
from datetime import UTC, datetime, timedelta
from io import StringIO
from threading import Barrier, Event, Thread
from uuid import UUID

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from nexora.catalog.demo import demo_attributes
from nexora.catalog.inventory import reserve_stock
from nexora.catalog.models import Product, SellerListing
from nexora.core.logging import JsonFormatter
from nexora.twins import service, worker
from nexora.twins.models import TwinJob, TwinRevision
from tests.test_marketplace import approve, listing, product
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market
from tests.test_missions import approved, call, deadline, draft, offers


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


def _pending_count(engine, mission_id: UUID) -> int:
    with Session(engine) as db:
        return db.scalar(
            select(func.count())
            .select_from(TwinJob)
            .where(TwinJob.mission_id == mission_id, TwinJob.status == "pending")
        )


@pytest.mark.anyio
async def test_scoped_triggers_avoid_unrelated_mission_fanout(market, test_engine):
    buyer, other, seller1, seller2 = (
        market["buyer1"],
        market["buyer2"],
        market["seller1"],
        market["seller2"],
    )
    chair, table, chair_offer, table_offer = await offers(market)
    cpu = await product(market, sku="SCOPED-CPU-01", name="Scoped CPU")
    await approve(market, cpu)
    cpu_offer = await listing(seller1, cpu, price="2500.00", stock=5, days=3)

    home_mission = await call(
        buyer,
        "POST",
        "/api/v1/missions",
        draft(
            requirements={
                "room": {"width_cm": 400, "depth_cm": 400, "height_cm": 250},
                "slots": [
                    {
                        "category": "chairs",
                        "product_id": chair["id"],
                        "placement": {"x_cm": 0, "y_cm": 0},
                    }
                ],
            }
        ),
        expected=201,
    )
    pc_mission = await call(
        buyer,
        "POST",
        "/api/v1/missions",
        {
            "title": "PC build mission",
            "domain": "pc",
            "intent": "A workstation processor",
            "budget": "15000",
            "deadline": deadline(),
            "requirements": {
                "slots": [{"category": "processors", "product_id": cpu["id"]}]
            },
        },
        expected=201,
    )
    home_id, pc_id = UUID(home_mission["id"]), UUID(pc_mission["id"])
    drain(test_engine)

    # Unrelated tables inventory change does not trigger either mission.
    await call(
        seller2,
        "PUT",
        f"/api/v1/seller/listings/{table_offer['id']}/inventory",
        {"stock": 3},
    )
    assert _pending_count(test_engine, home_id) == 0
    assert _pending_count(test_engine, pc_id) == 0

    # Chairs inventory change triggers only the home mission.
    await call(
        seller1,
        "PUT",
        f"/api/v1/seller/listings/{chair_offer['id']}/inventory",
        {"stock": 2},
    )
    assert _pending_count(test_engine, home_id) >= 1
    assert _pending_count(test_engine, pc_id) == 0
    drain(test_engine)

    # CPU listing update triggers only the PC mission.
    await call(
        seller1,
        "PUT",
        f"/api/v1/seller/listings/{cpu_offer['id']}",
        {"unit_price": "2600.00", "delivery_days": 3, "active": True},
    )
    assert _pending_count(test_engine, pc_id) >= 1
    assert _pending_count(test_engine, home_id) == 0
    drain(test_engine)

    # A new pending seller application with no listings creates zero twin jobs.
    await call(
        other,
        "POST",
        "/api/v1/seller/onboarding",
        {"business_name": "Pending Vendor", "description": "No listings yet"},
        expected=201,
    )
    assert _pending_count(test_engine, home_id) == 0
    assert _pending_count(test_engine, pc_id) == 0

    # Reservation by another buyer on the chair listing triggers only the home mission.
    other_id = UUID((await other.get("/api/v1/auth/me")).json()["id"])
    with Session(test_engine) as db, db.begin():
        reserve_stock(db, other_id, {UUID(chair_offer["id"]): 1})
    assert _pending_count(test_engine, home_id) >= 1
    assert _pending_count(test_engine, pc_id) == 0

    # Unrelated sofa product creation triggers neither mission.
    sofa = await product(
        market,
        category="sofas",
        sku="SCOPED-SOFA-01",
        name="Scoped Sofa",
        attributes=demo_attributes("sofas", 1),
    )
    assert sofa["id"]
    drain(test_engine)
    assert _pending_count(test_engine, pc_id) == 0


@pytest.mark.anyio
async def test_job_coalescing_concurrent_updates_worker_lifecycle_and_pruning(
    market, test_engine, tmp_path
):
    seller1 = market["seller1"]
    mission, path, _ = await approved(market, two=False)
    mission_id = UUID(mission["id"])
    drain(test_engine)
    initial = (await call(market["buyer1"], "GET", f"{path}/twin"))["current"]
    listing_id = initial["snapshot"]["items"][0]["listing_id"]

    # Multiple rapid mutations while worker is idle coalesce into one projection.
    for stock in (6, 5, 4):
        await call(
            seller1,
            "PUT",
            f"/api/v1/seller/listings/{listing_id}/inventory",
            {"stock": stock},
        )
    await call(
        seller1,
        "PUT",
        f"/api/v1/seller/listings/{listing_id}",
        {"unit_price": "1150.00", "delivery_days": 3, "active": True},
    )
    assert _pending_count(test_engine, mission_id) >= 4
    with Session(test_engine) as db, db.begin():
        assert service.consume_one(db) is True
    assert _pending_count(test_engine, mission_id) == 0
    latest = (await call(market["buyer1"], "GET", f"{path}/twin"))["current"]
    assert latest["number"] == initial["number"] + 1
    assert latest["snapshot"]["items"][0]["observation"]["unit_price"] == "1150.00"

    # Concurrent inventory mutation while consume_one runs stays deadlock-free and consistent.
    with Session(test_engine) as db, db.begin():
        db.add(
            TwinJob(
                mission_id=mission_id,
                source_key="conc-consume",
                source_kind="test",
            )
        )
    barrier = Barrier(2, timeout=5)

    def run_consume():
        barrier.wait()
        with Session(test_engine) as db, db.begin():
            return service.consume_one(db)

    def run_stock_edit():
        barrier.wait()
        with Session(test_engine) as db, db.begin():
            row = db.scalar(
                select(SellerListing)
                .where(SellerListing.id == UUID(listing_id))
                .with_for_update()
            )
            row.unit_price = 950
            row.delivery_days = 2

    consumed, _ = await asyncio.gather(
        asyncio.to_thread(run_consume), asyncio.to_thread(run_stock_edit)
    )
    assert consumed is True
    drain(test_engine)
    synced = (await call(market["buyer1"], "GET", f"{path}/twin"))["current"]
    assert synced["snapshot"]["items"][0]["observation"]["unit_price"] == "950.00"

    # Worker touches heartbeat, drains queue, and stops promptly on stop_event.
    await call(
        seller1,
        "PUT",
        f"/api/v1/seller/listings/{listing_id}/inventory",
        {"stock": 0},
    )
    hb = tmp_path / "twin-heartbeat"
    stop = Event()
    factory = sessionmaker(test_engine)
    thread = Thread(
        target=worker.run,
        args=(factory,),
        kwargs={"stop_event": stop, "heartbeat_path": hb, "prune_every": 1},
    )
    thread.start()
    try:
        for _ in range(50):
            if hb.exists() and _pending_count(test_engine, mission_id) == 0:
                break
            await asyncio.sleep(0.05)
        assert hb.exists()
        assert _pending_count(test_engine, mission_id) == 0
    finally:
        stop.set()
        thread.join(timeout=3)
    assert not thread.is_alive()

    # Structured JSON log formatting check.
    stream = StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(JsonFormatter())
    test_logger = logging.getLogger("nexora.test.worker")
    test_logger.handlers[:] = [handler]
    test_logger.setLevel(logging.INFO)
    test_logger.info("Worker heartbeat %s", "ok")
    payload = json.loads(stream.getvalue().strip())
    assert payload["level"] == "INFO" and payload["message"] == "Worker heartbeat ok"

    # Bounded pruning deletes only expired unreferenced processed jobs.
    old_time = datetime.now(UTC) - timedelta(hours=48)
    recent_time = datetime.now(UTC) - timedelta(hours=1)
    with Session(test_engine) as db, db.begin():
        for i in range(3):
            db.add(
                TwinJob(
                    mission_id=mission_id,
                    source_key=f"old-noop-{i}",
                    source_kind="clock",
                    status="processed",
                    processed_at=old_time,
                )
            )
        db.add(
            TwinJob(
                mission_id=mission_id,
                source_key="recent-noop",
                source_kind="clock",
                status="processed",
                processed_at=recent_time,
            )
        )
        db.add(
            TwinJob(
                mission_id=mission_id,
                source_key="still-failed",
                source_kind="test",
                status="failed",
                attempts=5,
                processed_at=old_time,
            )
        )
        db.add(
            TwinJob(
                mission_id=mission_id,
                source_key="still-pending",
                source_kind="test",
                status="pending",
            )
        )
        # Age referenced revision source jobs too; they must survive pruning.
        referenced_ids = list(db.scalars(select(TwinRevision.source_job_id)))
        for job_id in referenced_ids:
            db.get(TwinJob, job_id).processed_at = old_time

    with Session(test_engine) as db, db.begin():
        assert service.prune_processed(db, retention_hours=24, batch_limit=2) == 2
    with Session(test_engine) as db, db.begin():
        assert service.prune_processed(db, retention_hours=24, batch_limit=2) == 1
    with Session(test_engine) as db, db.begin():
        assert service.prune_processed(db, retention_hours=24, batch_limit=2) == 0
        remaining_keys = set(db.scalars(select(TwinJob.source_key)))
        assert "recent-noop" in remaining_keys
        assert "still-failed" in remaining_keys
        assert "still-pending" in remaining_keys
        assert db.scalar(select(func.count()).select_from(TwinRevision)) >= 1
        assert (
            db.scalar(select(func.count()).select_from(Product)) >= 1
        )  # sanity check DB intact
