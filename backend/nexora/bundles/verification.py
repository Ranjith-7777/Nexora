"""Compare the production CP-SAT planner with the previous bounded search."""

import argparse
import json
from decimal import Decimal
from math import ceil
from statistics import median
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from nexora.bundles.schemas import OptimizationInput, Slot
from nexora.bundles.service import offers, optimize
from nexora.catalog.models import Product
from nexora.compatibility import pc
from nexora.compatibility.models import Configuration, ConfigurationItem, OwnedProduct
from nexora.compatibility.schemas import Placement, RoomConstraints
from nexora.compatibility.service import canonical, catalogue_component, evaluate
from nexora.core.config import Settings
from nexora.db.session import database_engine
from nexora.identity.models import User

WORKSTATION = (*pc.CORE, "storage", "graphics-cards")
ROOM = RoomConstraints(width_cm=850, depth_cm=620, height_cm=310)


def fixtures(db):
    buyer = User(
        email=f"verification-{uuid4().hex}@benchmark.invalid",
        display_name="Bundle verification",
        password_hash="disabled",
        role_name="CUSTOMER",
    )
    db.add(buyer)
    db.flush()
    profile = Configuration(
        owner_id=buyer.id, name="Reference workstation", domain="pc", requirements={}
    )
    gaming_profile = Configuration(
        owner_id=buyer.id, name="Reference gaming build", domain="pc", requirements={}
    )
    db.add_all([profile, gaming_profile])
    db.flush()

    def product(category, index=2):
        key = db.scalar(
            select(Product.id).where(Product.slug == f"demo-{category}-{index:02}")
        )
        if key is None:
            raise ValueError("Run the updated marketplace seed before benchmarking")
        return catalogue_component(canonical(db, key))

    def furnishing(category, x, y, index=2):
        return Slot(
            category=category,
            placement=Placement(x_cm=x, y_cm=y),
            product_id=product(category, index).id,
        )

    pc_reference = {category: product(category) for category in WORKSTATION}
    for category, component in pc_reference.items():
        item = OwnedProduct(
            owner_id=buyer.id,
            product_id=component.id,
            category=category,
            name=component.name,
            attributes=component.attributes,
        )
        db.add(item)
        db.flush()
        configurations = []
        if category != "graphics-cards":
            configurations.append(profile)
        if category in {"graphics-cards", "storage"}:
            configurations.append(gaming_profile)
        db.add_all(
            ConfigurationItem(
                configuration_id=config.id,
                owned_product_id=item.id,
                owner_id=buyer.id,
                placement={},
            )
            for config in configurations
        )
    db.flush()
    gaming = [Slot(category=category) for category in pc.CORE]
    workstation = [Slot(category=category) for category in WORKSTATION]
    bedroom = [
        furnishing("beds", 20, 20),
        furnishing("wardrobes", 330, 20),
        furnishing("lighting", 650, 20),
        furnishing("rugs", 0, 0),
    ]
    interior = [
        *bedroom,
        furnishing("chairs", 320, 280),
        furnishing("tables", 500, 280, 3),
        furnishing("shelves", 700, 280),
    ]
    cases = {
        "six_component_gaming_core": ("pc", gaming, 180000, True),
        "gaming_pc_six_purchases_two_reused": ("pc", gaming, 180000, True),
        "eight_component_workstation": ("pc", workstation, 230000, True),
        "incompatible_locked_pc": (
            "pc",
            [
                slot.model_copy(
                    update={
                        "product_id": product(
                            slot.category, 1 if slot.category == "processors" else 2
                        ).id
                    }
                )
                for slot in gaming
            ],
            180000,
            False,
        ),
        "over_budget_pc": ("pc", gaming, 1, False),
        "gpu_upgrade_with_owned_parts": (
            "pc",
            [Slot(category="graphics-cards")],
            50000,
            True,
        ),
        "four_item_bedroom": ("home", bedroom, 65000, True),
        "seven_item_interior": ("home", interior, 100000, True),
        "competing_chair_offers": (
            "home",
            [furnishing("chairs", 20, 20, 3)],
            12000,
            True,
        ),
    }
    for name, (domain, slots, budget, expectation) in cases.items():
        upgrading = name == "gpu_upgrade_with_owned_parts"
        gaming_reuse = name == "gaming_pc_six_purchases_two_reused"
        request = OptimizationInput(
            domain=domain,
            budget=budget,
            slots=slots,
            room=ROOM if domain == "home" else None,
            configuration_id=profile.id
            if upgrading
            else gaming_profile.id
            if gaming_reuse
            else None,
            reuse_owned=False,
            priority="delivery" if name == "competing_chair_offers" else "price",
            limit=3,
        )
        reference = None
        if expectation:
            from dataclasses import replace

            expected = [
                replace(
                    catalogue_component(canonical(db, slot.product_id))
                    if slot.product_id
                    else product(slot.category),
                    placement=slot.placement.model_dump(),
                )
                for slot in slots
            ]
            complete = (
                list(pc_reference.values()) if upgrading or gaming_reuse else expected
            )
            assert evaluate(domain, complete, ROOM, [])["status"] == "compatible", name
            available, _ = offers(
                db, request, set(component.category for component in expected)
            )
            quote = [
                min(
                    (
                        o
                        for o in available[component.category]
                        if o.product.product_id == component.id
                    ),
                    key=lambda item: item.price,
                )
                for component in expected
            ]
            cost = sum(o.price for o in quote)
            assert cost <= request.budget and all(o.stock > 0 for o in quote), name
            reference = {
                "products": [item.name for item in complete],
                "cost": str(cost),
                "status": "compatible",
            }
        yield name, buyer.id, request, expectation, reference


def violations(bundle, request):
    return int(
        bundle["compatibility"]["status"] != "compatible"
        or Decimal(bundle["cost"]) > request.budget
        or bundle["delivery_days"] > request.max_delivery_days
        or bundle["vendor_count"] > request.max_vendors
    )


def run(db, iterations):
    results = {}
    for name, owner, request, expected, reference in fixtures(db):
        case = {
            "expected_feasible": expected,
            "independently_validated_reference": reference,
            "engines": {},
        }
        for baseline in (True, False):
            samples = [
                optimize(db, owner, request, baseline=baseline)
                for _ in range(iterations)
            ]
            times = sorted(sample["diagnostics"]["elapsed_ms"] for sample in samples)
            measured = samples[-1]
            bad = sum(
                violations(bundle, request)
                for sample in samples
                for bundle in sample["bundles"]
            )
            best = measured["bundles"][0] if measured["bundles"] else None
            case["engines"]["previous_bounded_search" if baseline else "cp_sat"] = {
                "iterations": iterations,
                "p50_ms": median(times),
                "p95_ms": times[ceil(0.95 * len(times)) - 1],
                "status": measured["status"],
                "solver_status": measured["solver_status"],
                "feasible_bundle_discovery_rate": sum(
                    bool(sample["bundles"]) for sample in samples
                )
                / iterations,
                "hard_constraint_violations": bad,
                "alternatives": len(measured["bundles"]),
                "best": {
                    key: best[key]
                    for key in (
                        "cost",
                        "delivery_days",
                        "vendor_count",
                        "objective_scores",
                    )
                }
                if best
                else None,
            }
            if not baseline:
                assert (
                    all(bool(sample["bundles"]) == expected for sample in samples)
                    and not bad
                ), (name, measured)
        results[name] = case
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--iterations", type=int, default=5)
    args = parser.parse_args()
    if not 1 <= args.iterations <= 30:
        parser.error("iterations must be from 1 to 30")
    settings = Settings()
    if settings.db_url is None:
        raise SystemExit("Configure PostgreSQL")
    engine = database_engine(settings.db_url)
    try:
        with Session(engine) as db:
            print(json.dumps(run(db, args.iterations), indent=2, default=str))
            db.rollback()
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
