"""Setups for the storefront, across both departments, without an account.

The optimizer works inside one domain, because PC and furnishing rules differ.
A setup that needs both is solved in turn against one shared budget: the
cheapest furnishings reserve their money first, the PC uses what is left, and
the furnishings are then solved again with the remainder. The result always
fits the budget. It is a feasible setup, never described as the best one.

Furniture is laid out on an open floor here, because the storefront does not
know the shopper's room. The answer says so, and the room planner does the
real check.
"""

from decimal import Decimal
from uuid import UUID

from sqlalchemy.orm import Session

from nexora.bundles.schemas import OptimizationInput, PreviewInput, Slot
from nexora.bundles.service import optimize
from nexora.catalog.specifications import category_spec
from nexora.compatibility.schemas import Placement, RoomConstraints

NOBODY = UUID(int=0)
CEILING = Decimal("1000000000")
OPEN_FLOOR = RoomConstraints(width_cm=100000, depth_cm=1000, height_cm=1000)


def preview(db: Session, data: PreviewInput) -> dict:
    slots: dict[str, list[Slot]] = {"pc": [], "home": []}
    for item in data.items:
        domain = category_spec(item.category).domain
        slots[domain].append(
            Slot(
                category=item.category,
                placement=Placement(x_cm=len(slots["home"]) * 1000, y_cm=0)
                if domain == "home"
                else Placement(),
                product_id=item.product_id,
                prefer=item.prefer,
                must_match=item.must_match,
            )
        )
    active = [domain for domain in ("home", "pc") if slots[domain]]

    def run(domain: str, budget: Decimal, priority: str) -> dict:
        return optimize(
            db,
            NOBODY,
            OptimizationInput(
                domain=domain,
                budget=max(budget, Decimal(0)),
                max_delivery_days=data.max_delivery_days,
                priority=priority,
                reuse_owned=False,
                slots=slots[domain],
                room=OPEN_FLOOR if domain == "home" else None,
                limit=1,
            ),
        )

    def cheapest(domain: str) -> tuple[Decimal | None, dict]:
        result = run(domain, CEILING, "price")
        found = result["bundles"]
        return (Decimal(found[0]["cost"]) if found else None), result

    floors = {domain: cheapest(domain) for domain in active}
    empty = [
        slot["category"]
        for _, result in floors.values()
        for slot in result["slots"]
        if not slot["candidates"]
    ]
    blocked = {
        domain: result["diagnostics"].get("frequent_conflicts") or []
        for domain, (cost, result) in floors.items()
        if cost is None
    }
    if blocked:
        return {
            "status": "no_match",
            "floor": None,
            "out_of_stock": empty,
            "conflicts": [str(reason) for rows in blocked.values() for reason in rows][
                :5
            ],
            "lines": [],
        }
    floor = sum((cost for cost, _ in floors.values()), Decimal(0))
    if floor > data.budget:
        return {
            "status": "over_budget",
            "floor": format(floor, ".2f"),
            "short_by": format(floor - data.budget, ".2f"),
            "out_of_stock": [],
            "conflicts": [],
            "lines": [],
        }

    remaining = data.budget
    chosen = {}
    # The PC goes first with the furnishing floor held back, then furnishings.
    for domain in ("pc", "home"):
        if domain not in active:
            continue
        held = sum(
            (floors[other][0] for other in active if other not in {*chosen, domain}),
            Decimal(0),
        )
        result = run(domain, remaining - held, data.priority)
        bundle = (result["bundles"] or floors[domain][1]["bundles"])[0]
        chosen[domain] = bundle
        remaining -= Decimal(bundle["cost"])
    lines = [line for bundle in chosen.values() for line in bundle["lines"]]
    cost = sum((Decimal(line["subtotal"]) for line in lines), Decimal(0))
    findings = [
        finding
        for bundle in chosen.values()
        for finding in bundle["compatibility"]["findings"]
        if finding.rule.startswith("pc.") and not finding.rule.startswith("pc.required")
    ]
    categories = {
        selection["product_id"]: selection["category"]
        for bundle in chosen.values()
        for selection in bundle["selections"]
    }
    return {
        "status": "feasible",
        "cost": format(cost, ".2f"),
        "left": format(data.budget - cost, ".2f"),
        "floor": format(floor, ".2f"),
        "delivery_days": max(bundle["delivery_days"] for bundle in chosen.values()),
        "lines": [
            {**line, "category": categories.get(line["product_id"])} for line in lines
        ],
        "checks": {
            status: sum(finding.status == status for finding in findings)
            for status in ("compatible", "unknown", "incompatible")
        },
        "room_checked": False,
        "out_of_stock": [],
        "conflicts": [],
    }
