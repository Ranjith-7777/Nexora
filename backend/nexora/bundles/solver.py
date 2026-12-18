from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from json import dumps
from uuid import UUID

from nexora.bundles.schemas import OptimizationInput
from nexora.compatibility.evidence import Component

MAX_BRANCHES = 8000
OBJECTIVES = (
    "price",
    "delivery",
    "vendors",
    "preferences",
    "reuse",
    "quality",
    "harmony",
)


@dataclass(frozen=True)
class Option:
    product: Component
    price: Decimal = Decimal("0.00")
    preferences: int = 0
    listing_id: UUID | None = None
    seller_id: UUID | None = None
    stock: int = 0
    days: int = 0
    seller: str | None = None
    slug: str | None = None
    sku: str | None = None
    slot_index: int = 0


@dataclass(frozen=True)
class Bundle:
    options: tuple[Option, ...]
    cost: Decimal
    days: int
    vendors: int
    preferences: int
    reused: int
    report: dict
    quality: int = 0
    harmony: int = 0

    def objectives(self):
        return (
            self.cost,
            self.days,
            self.vendors,
            -self.preferences,
            -self.reused,
            -self.quality,
            -self.harmony,
        )


def dominates(left, right):
    return left != right and all(
        first <= second for first, second in zip(left, right, strict=True)
    )


def solve(
    pools: list[list[Option]],
    data: OptimizationInput,
    retained: list[Component],
    validate: Callable[[list[Component]], dict],
    *,
    max_branches=MAX_BRANCHES,
):
    ordered = sorted(pools, key=len)
    lower_bounds = [Decimal(0)] * (len(ordered) + 1)
    for index in range(len(ordered) - 1, -1, -1):
        lower_bounds[index] = lower_bounds[index + 1] + min(
            (option.price for option in ordered[index]), default=Decimal(0)
        )
    chosen = []
    owned_ids = {product.id for product in retained}
    quantities = Counter()
    vendor_counts = Counter()
    stats = Counter(
        visited=0,
        evaluated=0,
        feasible=0,
        incompatible=0,
        unknown=0,
        budget_pruned=0,
        stock_pruned=0,
        vendor_pruned=0,
        ownership_pruned=0,
    )
    frontier = {}
    seen_allocations = set()
    unknown_reasons = Counter()
    incompatible_reasons = Counter()
    search_limited = False

    def visit(index, cost, days, preferences):
        nonlocal search_limited
        if stats["visited"] >= max_branches:
            search_limited = True
            return
        stats["visited"] += 1
        if cost + lower_bounds[index] > data.budget:
            stats["budget_pruned"] += 1
            return
        if index == len(ordered):
            stats["evaluated"] += 1
            report = validate([*retained, *(option.product for option in chosen)])
            status = report["status"]
            if status != "compatible":
                stats[status] += 1
                if status == "unknown":
                    unknown_reasons.update(report["missing_information"])
                else:
                    incompatible_reasons.update(
                        {
                            finding.rule: finding.explanation
                            for finding in report["violations"]
                        }.values()
                    )
                return
            stats["feasible"] += 1
            allocation = tuple(
                sorted(
                    (
                        str(option.listing_id or option.product.id),
                        dumps(option.product.placement, sort_keys=True),
                        option.preferences,
                    )
                    for option in chosen
                )
            )
            if allocation in seen_allocations:
                return
            seen_allocations.add(allocation)
            score = preferences + sum(item["matches"] for item in report["preferences"])
            bundle = Bundle(
                tuple(chosen),
                cost,
                days,
                len(vendor_counts),
                score,
                len(owned_ids),
                report,
            )
            metrics = bundle.objectives()
            if any(dominates(previous, metrics) for previous in frontier):
                return
            for previous in [
                previous for previous in frontier if dominates(metrics, previous)
            ]:
                del frontier[previous]
            ties = frontier.setdefault(metrics, [])
            if len(ties) < data.limit:
                ties.append(bundle)
            return

        for option in ordered[index]:
            if option.listing_id is None:
                if option.product.id in owned_ids:
                    stats["ownership_pruned"] += 1
                    continue
                owned_ids.add(option.product.id)
            else:
                if quantities[option.listing_id] >= option.stock:
                    stats["stock_pruned"] += 1
                    continue
                if (
                    option.seller_id not in vendor_counts
                    and len(vendor_counts) >= data.max_vendors
                ):
                    stats["vendor_pruned"] += 1
                    continue
                quantities[option.listing_id] += 1
                vendor_counts[option.seller_id] += 1
            chosen.append(option)
            visit(
                index + 1,
                cost + option.price,
                max(days, option.days),
                preferences + option.preferences,
            )
            chosen.pop()
            if option.listing_id is None:
                owned_ids.remove(option.product.id)
            else:
                quantities[option.listing_id] -= 1
                vendor_counts[option.seller_id] -= 1
                if vendor_counts[option.seller_id] == 0:
                    del vendor_counts[option.seller_id]
            if search_limited:
                break

    if all(ordered):
        visit(0, Decimal("0.00"), 0, 0)
    priority = OBJECTIVES.index(data.priority)
    metrics_order = sorted(frontier, key=lambda metrics: (metrics[priority], metrics))
    ranked = [
        frontier[metrics][index]
        for index in range(data.limit)
        for metrics in metrics_order
        if index < len(frontier[metrics])
    ][: data.limit]
    return ranked, {
        "branches_limited": search_limited,
        "counts": stats,
        "missing_specifications": [
            reason for reason, _ in unknown_reasons.most_common(10)
        ],
        "frequent_conflicts": [
            reason for reason, _ in incompatible_reasons.most_common(10)
        ],
    }
