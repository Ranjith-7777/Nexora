"""Axis-aligned room fit and explicit furnishing requirements."""

from itertools import combinations

from nexora.catalog.specifications import category_spec
from nexora.compatibility.evidence import Component, number, outcome, text, tokens
from nexora.compatibility.schemas import RoomConstraints

DIMENSIONS = ("width_cm", "depth_cm", "height_cm")
COORDINATES = ("x_cm", "y_cm", "z_cm")


def validate(items: list[Component], requirements: RoomConstraints):
    findings = []
    envelopes = []
    room = [getattr(requirements, key) for key in DIMENSIONS]
    if not items:
        findings.append(
            outcome(
                "room.furnishings",
                None,
                [],
                "Add furniture to check it.",
                missing=["furnishings"],
            )
        )
    for item in items:
        size = [number(item.attributes.get(key), minimum=0.001) for key in DIMENSIONS]
        missing = [
            f"{item.name}: {key}"
            for key, value in zip(DIMENSIONS, size, strict=True)
            if value is None
        ]
        missing.extend(
            f"Room: {key}"
            for key, value in zip(DIMENSIONS, room, strict=True)
            if value is None
        )
        position = [
            item.placement.get(key, 0 if key == "z_cm" else None) for key in COORDINATES
        ]
        placed = None not in position
        footprint = size[:]
        if item.placement.get("rotate"):
            footprint[:2] = reversed(footprint[:2])
        clearance = [item.placement.get(f"clearance_{key}", 0) for key in DIMENSIONS]
        extent = [
            float(value) + extra if value is not None else None
            for value, extra in zip(footprint, clearance, strict=True)
        ]
        end = [
            value + (offset or 0) if value is not None else None
            for value, offset in zip(extent, position, strict=True)
        ]
        too_big = any(
            used is not None and limit is not None and used > limit
            for used, limit in zip(end, room, strict=True)
        )
        if not placed:
            missing.append(f"{item.name}: floor placement coordinates")
        findings.append(
            outcome(
                "room.bounds",
                False if too_big else None if missing else True,
                [item],
                f"{item.name} does not fit inside the room."
                if too_big
                else f"{item.name} fits inside the room, with the space kept free around it.",
                {
                    "room_cm": room,
                    "dimensions_cm": size,
                    "position_cm": position,
                    "clearance_cm": clearance,
                },
                missing,
            )
        )
        if placed and None not in end:
            envelopes.append((item, position, end))

        required = tokens(item.attributes.get("requires_categories")) or set()
        for category in sorted(required):
            findings.append(
                outcome(
                    f"room.depends.{category}",
                    any(
                        other.category == category and other.id != item.id
                        for other in items
                    ),
                    [item],
                    f"{item.name} needs a separate item from {category_spec(category).name.lower()}.",
                )
            )
        for key, expected in requirements.must_match.get(item.category, {}).items():
            actual = item.attributes.get(key)
            matches = None if actual is None else text(actual) == text(expected)
            verb = "does not have" if matches is False else "has"
            findings.append(
                outcome(
                    f"room.requirement.{key}",
                    matches,
                    [item],
                    f"{item.name} {verb} the {key.replace('_', ' ')} you asked for.",
                    {"expected": expected, "actual": actual},
                    [f"{item.name}: {key}"] if actual is None else [],
                )
            )

    for (first, start_a, end_a), (second, start_b, end_b) in combinations(envelopes, 2):
        if (first.category == "rugs") != (second.category == "rugs"):
            continue
        collides = all(
            max(lower_a, lower_b) < min(upper_a, upper_b)
            for lower_a, lower_b, upper_a, upper_b in zip(
                start_a, start_b, end_a, end_b, strict=True
            )
        )
        findings.append(
            outcome(
                "room.overlap",
                not collides,
                [first, second],
                f"{first.name} and {second.name} overlap."
                if collides
                else f"{first.name} and {second.name} do not overlap.",
                {str(first.id): [start_a, end_a], str(second.id): [start_b, end_b]},
            )
        )
    for category in requirements.required_categories:
        present = any(item.category == category for item in items)
        verb = "has" if present else "still needs"
        findings.append(
            outcome(
                f"room.required.{category}",
                present,
                [],
                f"The room {verb} something from {category_spec(category).name.lower()}.",
            )
        )
    return findings


def preferences(items: list[Component], requirements: RoomConstraints):
    return [
        {
            "item": item.id,
            "attribute": key,
            "preferred": expected,
            "actual": item.attributes.get(key),
            "matches": text(item.attributes.get(key)) == text(expected),
        }
        for item in items
        for key, expected in requirements.prefer.get(item.category, {}).items()
    ]
