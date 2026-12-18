"""Measure the real planner against an already seeded local catalogue."""

import argparse
import json
from math import ceil
from statistics import median
from uuid import UUID

from sqlalchemy.orm import Session

from nexora.bundles.schemas import OptimizationInput, RoomConstraints, Slot
from nexora.bundles.service import optimize
from nexora.compatibility.schemas import Placement
from nexora.core.config import Settings
from nexora.db.session import database_engine


def cases():
    room = RoomConstraints(width_cm=550, depth_cm=430, height_cm=280)
    chair = Slot(category="chairs", placement=Placement(x_cm=0, y_cm=0))
    table = Slot(category="tables", placement=Placement(x_cm=180, y_cm=0))
    light = Slot(category="lighting", placement=Placement(x_cm=380, y_cm=0))
    rug = Slot(category="rugs", placement=Placement(x_cm=0, y_cm=0))
    return {
        "two_furnishings": OptimizationInput(
            domain="home",
            budget=12000,
            room=room,
            slots=[chair, table],
            reuse_owned=False,
        ),
        "three_furnishings": OptimizationInput(
            domain="home",
            budget=22000,
            room=room,
            slots=[chair, table, light],
            reuse_owned=False,
        ),
        "four_furnishings": OptimizationInput(
            domain="home",
            budget=35000,
            room=room,
            slots=[chair, table, light, rug],
            reuse_owned=False,
        ),
        "unfillable_room": OptimizationInput(
            domain="home",
            budget=12000,
            room=room.model_copy(update={"width_cm": 5}),
            slots=[chair, table],
            reuse_owned=False,
        ),
        "pc_with_incomplete_catalogue_specs": OptimizationInput(
            domain="pc",
            budget=120_000,
            slots=[
                Slot(category=category)
                for category in (
                    "processors",
                    "motherboards",
                    "ram",
                    "cabinets",
                    "power-supplies",
                    "cooling-systems",
                )
            ],
            reuse_owned=False,
        ),
    }


def run(iterations):
    settings = Settings()
    if settings.db_url is None:
        raise RuntimeError("Set the Nexora PostgreSQL connection")
    engine = database_engine(settings.db_url)
    result = {}
    try:
        for name, query in cases().items():
            samples = []
            for _ in range(iterations + 1):
                with Session(engine) as db:
                    samples.append(optimize(db, UUID(int=0), query))
            measured = sorted(
                sample["diagnostics"]["elapsed_ms"] for sample in samples[1:]
            )
            last = samples[-1]
            result[name] = {
                "iterations": iterations,
                "cold_ms": samples[0]["diagnostics"]["elapsed_ms"],
                "p50_ms": round(median(measured), 2),
                "p95_ms": measured[ceil(iterations * 0.95) - 1],
                "status": last["status"],
                "complete_within_scope": last["complete_within_scope"],
                "counts": last["diagnostics"]["counts"],
                "returned": len(last["bundles"]),
                "stocked_choices_by_slot": [
                    slot["candidates"] for slot in last["slots"]
                ],
            }
    finally:
        engine.dispose()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--iterations", type=int, default=12)
    arguments = parser.parse_args()
    if not 1 <= arguments.iterations <= 100:
        parser.error("iterations must be from 1 to 100")
    print(json.dumps(run(arguments.iterations), indent=2))


if __name__ == "__main__":
    main()
