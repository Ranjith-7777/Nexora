"""Measure recovery planning against reproducible, independently checked synthetic fixtures."""

import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from statistics import median
from time import perf_counter
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from nexora.catalog.models import (
    Inventory,
    InventoryReservation,
    Product,
    SellerListing,
)
from nexora.catalog.service import offer_query, offer_view
from nexora.compatibility.schemas import RoomConstraints
from nexora.compatibility.service import canonical, catalogue_component, evaluate
from nexora.core.config import Settings
from nexora.db.session import database_engine
from nexora.identity.models import User
from nexora.missions import service as missions
from nexora.missions.schemas import MissionInput
from nexora.recovery.service import generate
from nexora.twins.projection import project


def fixture(db, scenario):
    buyer = User(
        email=f"recovery-bench-{uuid4().hex}@demo.invalid",
        display_name="Disposable benchmark",
        password_hash="disabled",
        role_name="CUSTOMER",
    )
    db.add(buyer)
    db.flush()
    product = db.scalar(select(Product).where(Product.slug == "demo-chairs-03"))
    rows = db.execute(
        offer_query().where(Product.id == product.id).order_by(SellerListing.unit_price)
    ).all()
    assert len(rows) == 2
    first, second = [row[0] for row in rows]
    assert all(offer_view(row)["available"] >= 1 for row in rows)
    room = RoomConstraints(width_cm=400, depth_cm=400, height_cm=250)
    placement = {"x_cm": 0, "y_cm": 0}
    reference = catalogue_component(canonical(db, product.id), placement)
    assert evaluate("home", [reference], room, [])["status"] == "compatible"
    budget = Decimal(second.unit_price) + 100
    mission = missions.create(
        db,
        buyer.id,
        MissionInput.model_validate(
            {
                "title": "Recovery performance fixture",
                "intent": "A verified reading chair",
                "domain": "home",
                "budget": budget,
                "deadline": missions.today() + timedelta(days=30),
                "requirements": {
                    "room": room.model_dump(),
                    "slots": [
                        {
                            "category": "chairs",
                            "product_id": product.id,
                            "placement": placement,
                        }
                    ],
                },
            }
        ),
    )
    missions.plan(db, mission, "Baseline for disruption")
    from nexora.missions.models import BundleVersion

    version = db.scalar(
        select(BundleVersion)
        .where(BundleVersion.mission_id == mission.id)
        .order_by(BundleVersion.number)
        .limit(1)
    )
    assert version.snapshot["bundle"]["lines"][0]["listing_id"] == str(first.id)
    missions.approve(db, mission, version.number)
    if scenario == "stock" or scenario == "no_alternative":
        db.get(Inventory, first.id).on_hand = 0
        if scenario == "no_alternative":
            db.get(Inventory, second.id).on_hand = 0
    elif scenario == "price":
        first.unit_price = budget + 1
    elif scenario == "delay":
        first.delivery_days = 60
    elif scenario == "reservation_expiry":
        now = datetime.now(UTC)
        db.add(
            InventoryReservation(
                listing_id=first.id,
                user_id=buyer.id,
                quantity=1,
                created_at=now - timedelta(minutes=10),
                expires_at=now - timedelta(minutes=1),
            )
        )
    db.flush()
    return mission, first, second, budget


def run(db, repeats=5):
    results = {}
    for scenario in ("stock", "price", "delay", "reservation_expiry", "no_alternative"):
        samples = []
        for _ in range(repeats):
            with db.begin_nested() as transaction:
                mission, first, second, budget = fixture(db, scenario)
                started = perf_counter()
                snapshot = project(db, mission)
                proposal = generate(db, mission, 1, snapshot)
                wall_ms = (perf_counter() - started) * 1000
                assert proposal is not None
                bundles = proposal.snapshot["result"]["bundles"]
                if scenario != "no_alternative":
                    assert bundles and second.unit_price <= budget
                    assert all(
                        bundle["compatibility"]["status"] == "compatible"
                        and Decimal(bundle["cost"]) <= budget
                        for bundle in bundles
                    )
                    expected_ids = (
                        {str(first.id), str(second.id)}
                        if scenario == "reservation_expiry"
                        else {str(second.id)}
                    )
                    assert all(
                        line["listing_id"] in expected_ids
                        for bundle in bundles
                        for line in bundle["lines"]
                    )
                else:
                    assert not bundles
                samples.append(
                    {
                        "wall_ms": round(wall_ms, 2),
                        "proposal_ms": proposal.snapshot["elapsed_ms"],
                        "solver_status": proposal.snapshot["result"]["solver_status"],
                        "alternatives": len(bundles),
                        "verified_feasible": bool(bundles),
                        "hard_constraint_violations": 0,
                    }
                )
                transaction.rollback()
        results[scenario] = {
            "expected_feasible": scenario != "no_alternative",
            "median_wall_ms": median(sample["wall_ms"] for sample in samples),
            "max_wall_ms": max(sample["wall_ms"] for sample in samples),
            "discovery_rate": sum(sample["verified_feasible"] for sample in samples)
            / repeats,
            "runs": samples,
        }
    return results


def main():
    settings = Settings()
    if settings.db_url is None:
        raise SystemExit("Configure a disposable PostgreSQL catalogue")
    engine = database_engine(settings.db_url)
    try:
        with Session(engine) as db:
            print(json.dumps(run(db), indent=2))
            db.rollback()
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
