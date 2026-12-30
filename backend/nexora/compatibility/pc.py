"""Deterministic consumer PC rules. Missing or malformed specifications stay unknown."""

from collections import Counter, defaultdict
from decimal import Decimal

from nexora.catalog.specifications import category_spec
from nexora.compatibility.evidence import (
    Component,
    number,
    outcome,
    text,
    tokens,
    whole,
)

CORE = (
    "processors",
    "motherboards",
    "ram",
    "cabinets",
    "power-supplies",
    "cooling-systems",
)
SINGLE = (*CORE[:2], *CORE[3:])
POWER_CONSUMERS = {
    "processors",
    "graphics-cards",
    "motherboards",
    "ram",
    "storage",
    "cooling-systems",
}


def compare(rule, refs, parse, match, description):
    raw = [item.attributes.get(key) for item, key in refs]
    values = [convert(value) for convert, value in zip(parse, raw, strict=True)]
    items = [item for item, _ in refs]
    evidence = {str(item.id): {} for item in items}
    missing = []
    for (item, key), value, parsed in zip(refs, raw, values, strict=True):
        evidence[str(item.id)][key] = value
        if parsed is None:
            missing.append(f"{item.name}: {key}")
    return outcome(
        rule,
        None if missing else match(*values),
        items,
        description,
        evidence,
        missing,
    )


def counts(value):
    if value is None:
        return None
    result = Counter()
    for entry in value.split(","):
        name, sep, quantity = entry.rpartition(":")
        key, amount = text(name), whole(quantity)
        if (
            not sep
            or not key
            or amount is None
            or key in result
            or (key == "none" and amount)
        ):
            return None
        result[key] = amount
    return result


def positive(value):
    return number(value, minimum=Decimal("0.001"))


def modules(value):
    return whole(value, minimum=1)


def validate(items: list[Component]):
    parts = defaultdict(list)
    for item in items:
        parts[item.category].append(item)
    findings = [
        outcome(
            f"pc.required.{category}",
            None,
            [],
            f"A complete PC needs {category_spec(category).name.lower()}.",
            missing=[category],
        )
        for category in CORE
        if not parts[category]
    ]
    findings.extend(
        outcome(
            f"pc.quantity.{category}",
            False,
            parts[category],
            f"A PC takes only one item from {category_spec(category).name.lower()}.",
        )
        for category in SINGLE
        if len(parts[category]) > 1
    )
    cpu, board, case, psu, cooler = (
        next(iter(parts[category]), None)
        for category in (
            "processors",
            "motherboards",
            "cabinets",
            "power-supplies",
            "cooling-systems",
        )
    )
    ram, drives, gpus = (
        parts[category] for category in ("ram", "storage", "graphics-cards")
    )

    if cpu and board:
        findings.extend(
            [
                compare(
                    "pc.cpu_socket",
                    [(cpu, "socket"), (board, "socket")],
                    [text, text],
                    lambda left, right: left == right,
                    "The processor and the motherboard need the same socket.",
                ),
                compare(
                    "pc.chipset_cpu",
                    [
                        (cpu, "model_name"),
                        (board, "supported_cpu_models"),
                        (board, "chipset"),
                    ],
                    [text, tokens, text],
                    lambda model, supported, _chipset: model in supported,
                    "The motherboard maker has to list this processor as supported.",
                ),
            ]
        )
    if board and ram:
        for stick in ram:
            findings.append(
                compare(
                    "pc.ram_type",
                    [(board, "memory_type"), (stick, "memory_type")],
                    [text, text],
                    lambda expected, actual: expected == actual,
                    "The memory has to be the type the motherboard takes.",
                )
            )
        findings.extend(
            [
                compare(
                    "pc.ram_slots",
                    [(board, "memory_slots"), *((stick, "modules") for stick in ram)],
                    [modules] * (1 + len(ram)),
                    lambda limit, *used: sum(used) <= limit,
                    "The memory sticks have to fit in the motherboard's memory slots.",
                ),
                compare(
                    "pc.ram_capacity",
                    [
                        (board, "max_memory_gb"),
                        *((stick, "capacity_gb") for stick in ram),
                    ],
                    [positive] * (1 + len(ram)),
                    lambda limit, *used: sum(used) <= limit,
                    "The motherboard has to support this much memory.",
                ),
            ]
        )
    if board and case:
        findings.append(
            compare(
                "pc.board_case",
                [(board, "form_factor"), (case, "supported_form_factors")],
                [text, tokens],
                lambda board_size, supported: board_size in supported,
                "The case has to take a motherboard of this size.",
            )
        )
    if case:
        for gpu in gpus:
            findings.append(
                compare(
                    "pc.gpu_clearance",
                    [(gpu, "length_mm"), (case, "gpu_clearance_mm")],
                    [positive, positive],
                    lambda length, clearance: length <= clearance,
                    "The graphics card has to be shorter than the space inside the case.",
                )
            )
    if board and drives:
        findings.append(
            compare(
                "pc.storage_interfaces",
                [(board, "storage_ports"), *((drive, "interface") for drive in drives)],
                [counts, *([text] * len(drives))],
                lambda available, *interfaces: Counter(interfaces) <= available,
                "The motherboard needs a free port of the right kind for each drive.",
            )
        )
    if psu:
        consumers = [item for item in items if item.category in POWER_CONSUMERS]
        findings.append(
            compare(
                "pc.psu_capacity",
                [(psu, "power_w"), *((item, "power_w") for item in consumers)],
                [positive, *([number] * len(consumers))],
                lambda capacity, *draws: sum(draws) * Decimal("1.20") <= capacity,
                "The power supply has to cover what the parts draw, with 20% to spare.",
            )
        )
        powered = [
            item
            for item in items
            if item.category
            in {
                "processors",
                "motherboards",
                "graphics-cards",
                "storage",
                "cooling-systems",
            }
        ]
        findings.append(
            compare(
                "pc.psu_connectors",
                [
                    (psu, "available_connectors"),
                    *((item, "required_connectors") for item in powered),
                ],
                [counts] * (1 + len(powered)),
                lambda supplied, *required: sum(required, Counter()) <= supplied,
                "The power supply needs enough plugs of each kind the parts use.",
            )
        )
    if cooler and cpu:
        findings.append(
            compare(
                "pc.cooler_mount",
                [(cpu, "socket"), (cooler, "socket")],
                [text, tokens],
                lambda socket, mounts: socket in mounts,
                "The cooler has to mount on this processor socket.",
            )
        )
    if cooler and case:
        findings.append(
            compare(
                "pc.cooler_height",
                [(cooler, "height_mm"), (case, "cooler_clearance_mm")],
                [positive, positive],
                lambda height, clearance: height <= clearance,
                "The cooler has to be shorter than the space above the processor in the case.",
            )
        )
    return findings
