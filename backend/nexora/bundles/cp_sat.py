"""Integer offer assignment with compatibility propagation and final validation."""

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from decimal import Decimal
from itertools import combinations
from time import monotonic

from ortools.sat.python import cp_model

from nexora.bundles.solver import Bundle
from nexora.compatibility import furniture, pc
from nexora.compatibility.evidence import number, text
from nexora.compatibility.harmony import palette

LOCAL_PC = {
    "pc.cpu_socket",
    "pc.chipset_cpu",
    "pc.ram_type",
    "pc.board_case",
    "pc.gpu_clearance",
    "pc.cooler_mount",
    "pc.cooler_height",
}
POWERED = {"processors", "motherboards", "graphics-cards", "storage", "cooling-systems"}


@dataclass
class Compatibility:
    missing: set[str] = field(default_factory=set)
    conflicts: set[str] = field(default_factory=set)

    def permits(self, findings):
        for finding in findings:
            if finding.status == "incompatible":
                self.conflicts.add(finding.explanation)
            elif finding.status == "unknown":
                self.missing.update(finding.missing)
        return all(finding.status == "compatible" for finding in findings)


def local_rules(domain, room, products):
    if domain == "pc":
        return [
            finding
            for finding in pc.validate(list(products))
            if finding.rule in LOCAL_PC
        ]
    rules = {"room.bounds", "room.overlap"}
    return [
        finding
        for finding in furniture.validate(list(products), room)
        if finding.rule in rules or finding.rule.startswith("room.requirement.")
    ]


def mandatory_evidence(domain, item):
    if domain != "pc":
        return []
    expected = []
    if item.category in pc.POWER_CONSUMERS:
        expected.append(("power_w", number))
    if item.category in POWERED:
        expected.append(("required_connectors", pc.counts))
    extra = {
        "processors": [("socket", text), ("model_name", text)],
        "motherboards": [("memory_slots", pc.modules), ("max_memory_gb", pc.positive)],
        "ram": [("modules", pc.modules), ("capacity_gb", pc.positive)],
        "power-supplies": [
            ("power_w", pc.positive),
            ("available_connectors", pc.counts),
        ],
    }
    expected.extend(extra.get(item.category, ()))
    return [
        f"{item.name}: {key}"
        for key, parser in expected
        if parser(item.attributes.get(key)) is None
    ]


def quality(item):
    signals = {
        "processors": ("cores", 16),
        "graphics-cards": ("memory_gb", 24),
        "ram": ("capacity_gb", 64),
        "storage": ("capacity_gb", 4096),
        "monitors": ("refresh_hz", 240),
    }
    if item.category not in signals:
        return 0
    key, benchmark = signals[item.category]
    value = number(item.attributes.get(key))
    return min(100, int(value * 100 / benchmark)) if value is not None else 0


def harmony(left, right):
    values = left.attributes, right.attributes
    colour = palette(*(attrs.get("colour") for attrs in values))
    points = round(40 * colour) if colour is not None else 0
    for key, weight in (("style", 30), ("material", 20), ("texture", 10)):
        a, b = (text(attrs.get(key)) for attrs in values)
        if a is not None and a == b:
            points += weight
    return points


def cents(value):
    return int(value * 100)


def compatibility_key(option):
    return option.product.product_id if option.listing_id else option.product.id


def solve_cp(
    pools, data, retained, room, validate, *, time_limit=3.0, fixed_sellers=frozenset()
):
    deadline = monotonic() + time_limit
    model = cp_model.CpModel()
    evidence = Compatibility()
    stats = Counter(
        evaluated=0, feasible=0, incompatible=0, unknown=0, compatibility_pruned=0
    )
    stock = defaultdict(list)
    owners = defaultdict(list)
    vendors = defaultdict(list)
    retained_ids = {item.id for item in retained}
    variables = []
    slots = []
    for i, pool in enumerate(pools):
        slot = []
        for j, option in enumerate(pool):
            item = option.product
            needed = mandatory_evidence(data.domain, item)
            valid = evidence.permits(local_rules(data.domain, room, [item]))
            if valid:
                valid = all(
                    evidence.permits(local_rules(data.domain, room, [fixed, item]))
                    for fixed in retained
                    if fixed.id != item.id
                )
            if needed or not valid:
                evidence.missing.update(needed)
                stats["compatibility_pruned"] += 1
                continue
            chosen = model.new_bool_var(f"x_{i}_{j}")
            slot.append((option, chosen))
            variables.append((option, chosen))
            if option.listing_id:
                stock[option.listing_id].append((option.stock, chosen))
                vendors[option.seller_id].append(chosen)
            else:
                owners[item.id].append(chosen)
        slots.append(slot)
        model.add_exactly_one([chosen for _, chosen in slot])

    for entries in stock.values():
        model.add(
            sum(chosen for _, chosen in entries) <= min(count for count, _ in entries)
        )
    for item_id, group in owners.items():
        model.add(sum(group) <= int(item_id not in retained_ids))

    seller_flags = [model.new_constant(1) for _ in fixed_sellers]
    for i, (seller, group) in enumerate(vendors.items()):
        if seller in fixed_sellers:
            continue
        flag = model.new_bool_var(f"seller_{i}")
        model.add_max_equality(flag, group)
        seller_flags.append(flag)
    model.add(sum(seller_flags) <= data.max_vendors)
    price = sum(cents(item.price) * chosen for item, chosen in variables)
    model.add(price <= cents(data.budget))
    delay = model.new_int_var(0, data.max_delivery_days, "delivery")
    for option, chosen in variables:
        model.add(delay >= option.days * chosen)

    style_terms = []
    for first, second in combinations(slots, 2):
        cache = {}
        for a, x in first:
            for b, y in second:
                key = compatibility_key(a), compatibility_key(b)
                if key not in cache:
                    cache[key] = evidence.permits(
                        local_rules(data.domain, room, (a.product, b.product))
                    )
                if not cache[key]:
                    model.add_at_most_one(x, y)
                elif data.domain == "home":
                    points = harmony(a.product, b.product)
                    if points and data.priority == "harmony":
                        together = model.new_bool_var(f"h_{x.index}_{y.index}")
                        model.add(together <= x)
                        model.add(together <= y)
                        model.add(together >= x + y - 1)
                        style_terms.append(points * together)
    if data.domain == "home":
        style_terms.extend(
            harmony(option.product, fixed) * chosen
            for option, chosen in variables
            for fixed in retained
        )
    preference = sum(
        (
            option.preferences
            + sum(
                text(option.product.attributes.get(key)) == text(value)
                for key, value in room.prefer.get(option.product.category, {}).items()
            )
        )
        * chosen
        for option, chosen in variables
    )
    performance = sum(quality(option.product) * chosen for option, chosen in variables)
    purchases = sum(chosen for option, chosen in variables if option.listing_id)
    target = {
        "price": price,
        "delivery": delay,
        "vendors": sum(seller_flags),
        "preferences": -preference,
        "reuse": purchases,
        "quality": -performance,
        "harmony": -sum(style_terms),
    }[data.priority]
    # Cost breaks primary-objective ties in integer paise.
    model.minimize(
        target
        if data.priority == "price"
        else target * (cents(data.budget) + 1) + price
    )

    bundles = []
    result = "UNKNOWN"
    search_limited = False
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 42
    while monotonic() < deadline:
        solver.parameters.max_time_in_seconds = max(0.001, deadline - monotonic())
        status = solver.solve(model)
        if status == cp_model.MODEL_INVALID:
            raise RuntimeError("Invalid bundle optimizer constraint model")
        if status == cp_model.INFEASIBLE:
            if not bundles:
                result = "UNKNOWN" if evidence.missing else "INFEASIBLE"
            break
        if status == cp_model.UNKNOWN:
            search_limited = True
            break
        picked = [
            (option, var) for option, var in variables if solver.boolean_value(var)
        ]
        options = tuple(option for option, _ in picked)
        items = [*retained, *(option.product for option in options)]
        report = validate(items)
        stats["evaluated"] += 1
        stats["feasible" if report["status"] == "compatible" else report["status"]] += 1
        # Keep the domain evaluator as final authority, including aggregate and
        # graph constraints. Exclude equivalent product selections across sellers.
        if report["status"] == "compatible":
            if not bundles:
                result = solver.status_name(status)
            bundles.append(
                Bundle(
                    options,
                    sum((option.price for option in options), Decimal("0.00")),
                    max((option.days for option in options), default=0),
                    len(
                        set(fixed_sellers)
                        | {option.seller_id for option in options if option.listing_id}
                    ),
                    sum(option.preferences for option in options)
                    + sum(item["matches"] for item in report["preferences"]),
                    len(retained)
                    + sum(option.listing_id is None for option in options),
                    report,
                    sum(quality(item) for item in items),
                    sum(harmony(a, b) for a, b in combinations(items, 2))
                    if data.domain == "home"
                    else 0,
                )
            )
            model.add_bool_or([var.negated() for _, var in picked])
            if len(bundles) >= data.limit:
                break
        else:
            evidence.missing.update(report["missing_information"])
            evidence.conflicts.update(
                finding.explanation for finding in report["violations"]
            )
            selected_products = [compatibility_key(option) for option in options]
            selected_equivalents = [
                sum(
                    var
                    for candidate, var in slot
                    if compatibility_key(candidate) == selected
                )
                for slot, selected in zip(slots, selected_products, strict=True)
            ]
            model.add(sum(selected_equivalents) <= len(selected_products) - 1)
    else:
        search_limited = True
    if not bundles and search_limited:
        result = "UNKNOWN"
    return bundles, {
        "solver_status": result,
        "branches_limited": search_limited,
        "counts": stats,
        "missing_specifications": sorted(evidence.missing)[:15],
        "frequent_conflicts": sorted(evidence.conflicts)[:10],
    }
