from collections import defaultdict
from dataclasses import replace
from time import perf_counter
from uuid import NAMESPACE_URL, UUID, uuid5

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from nexora.bundles.cp_sat import quality, solve_cp
from nexora.bundles.schemas import OptimizationInput
from nexora.bundles.solver import Option, solve
from nexora.catalog.inventory import reserved_quantity
from nexora.catalog.models import Category, Inventory, Product, SellerListing
from nexora.catalog.service import offer_query, product_views
from nexora.catalog.specifications import category_spec
from nexora.compatibility import graph
from nexora.compatibility.evidence import text
from nexora.compatibility.models import Configuration, OwnedProduct
from nexora.compatibility.schemas import RoomConstraints
from nexora.compatibility.service import (
    catalogue_component,
    evaluate,
    find_private,
    linked_products,
    members,
    owned_component,
)
from nexora.identity.models import SellerProfile

OFFER_LIMIT = 120
SLOT_LIMIT = 32


def offers(
    db: Session,
    data: OptimizationInput,
    categories: set[str],
    *,
    listing_allowlist=None,
):
    base = (
        offer_query()
        .join(Category, Product.category_id == Category.id)
        .where(
            Product.status == "approved",
            SellerProfile.status == "approved",
            SellerListing.active,
            SellerListing.currency == "INR",
            SellerListing.unit_price <= data.budget,
            SellerListing.delivery_days <= data.max_delivery_days,
            Inventory.on_hand > reserved_quantity(SellerListing.id),
        )
    )
    if data.allowed_seller_ids:
        base = base.where(SellerListing.seller_id.in_(data.allowed_seller_ids))
    if listing_allowlist is not None:
        base = base.where(SellerListing.id.in_(listing_allowlist))
    rows = {}
    captured = {}
    for category in sorted(categories):
        query = base.where(Category.slug == category)
        cheaper = db.execute(
            query.order_by(
                SellerListing.unit_price, SellerListing.delivery_days, SellerListing.id
            ).limit(OFFER_LIMIT + 1)
        ).all()
        captured[category] = len(cheaper) <= OFFER_LIMIT
        faster = (
            db.execute(
                query.order_by(
                    SellerListing.delivery_days,
                    SellerListing.unit_price,
                    SellerListing.id,
                ).limit(SLOT_LIMIT)
            ).all()
            if not captured[category]
            else []
        )
        locks = [
            slot
            for slot in data.slots
            if slot.category == category and (slot.product_id or slot.listing_id)
        ]
        locked = (
            db.execute(
                query.where(
                    or_(
                        Product.id.in_(
                            {slot.product_id for slot in locks if slot.product_id}
                        ),
                        SellerListing.id.in_(
                            {slot.listing_id for slot in locks if slot.listing_id}
                        ),
                    )
                ).order_by(SellerListing.unit_price, SellerListing.id)
            ).all()
            if locks
            else []
        )
        rows[category] = {
            row[0].id: row for row in [*cheaper[:OFFER_LIMIT], *faster, *locked]
        }
    products = {
        row[2].id: row[2] for category in rows.values() for row in category.values()
    }
    views = {view["id"]: view for view in product_views(db, list(products.values()))}
    options = defaultdict(list)
    for category, category_rows in rows.items():
        for (
            listing,
            variant,
            product,
            seller,
            stock,
            reserved,
        ) in category_rows.values():
            view = views[product.id]
            options[category].append(
                Option(
                    product=catalogue_component(view),
                    price=listing.unit_price,
                    listing_id=listing.id,
                    seller_id=listing.seller_id,
                    stock=stock - reserved,
                    days=listing.delivery_days,
                    seller=seller,
                    slug=view["slug"],
                    sku=variant.sku,
                )
            )
    return options, captured


def matches(attributes, conditions):
    return sum(
        text(attributes.get(key)) == text(expected)
        for key, expected in conditions.items()
    )


def shortlist(options: list[Option], priority, limit):
    def cost(option):
        return (
            option.price,
            option.days,
            -option.preferences,
            str(option.listing_id or option.product.id),
        )

    def speed(option):
        return (
            option.days,
            option.price,
            -option.preferences,
            str(option.listing_id or option.product.id),
        )

    def preferred(option):
        return -option.preferences, *cost(option)

    ordered = {
        "price": cost,
        "delivery": speed,
        "preferences": preferred,
        "reuse": lambda option: (option.listing_id is not None, *cost(option)),
        "vendors": cost,
        "quality": lambda option: (-quality(option.product), *cost(option)),
        "harmony": preferred,
    }[priority]
    if len(options) <= limit:
        return sorted(options, key=ordered)
    selected = {}
    for rank in (ordered, cost, speed, preferred):
        for option in sorted(options, key=rank)[: limit // 4]:
            selected[option.listing_id or option.product.id] = option
    for option in sorted(options, key=ordered):
        if len(selected) >= limit:
            break
        selected[option.listing_id or option.product.id] = option
    return sorted(selected.values(), key=ordered)


def bundle_view(bundle, retained):
    lines = {}
    reused = [
        {"id": item.id, "name": item.name, "category": item.category}
        for item in retained
    ]
    for option in bundle.options:
        if option.listing_id is None:
            reused.append(
                {
                    "id": option.product.id,
                    "name": option.product.name,
                    "category": option.product.category,
                }
            )
            continue
        line = lines.setdefault(
            option.listing_id,
            {
                "listing_id": option.listing_id,
                "product_id": option.product.product_id,
                "name": option.product.name,
                "slug": option.slug,
                "seller": option.seller,
                "sku": option.sku,
                "unit_price": format(option.price, ".2f"),
                "seller_id": option.seller_id,
                "delivery_days": option.days,
                "quantity": 0,
            },
        )
        line["quantity"] += 1
        line["subtotal"] = format(option.price * line["quantity"], ".2f")
    return {
        "cost": format(bundle.cost, ".2f"),
        "currency": "INR",
        "delivery_days": bundle.days,
        "vendor_count": bundle.vendors,
        "preference_matches": bundle.preferences,
        "objective_scores": {
            "quality_points": bundle.quality,
            "harmony_points": bundle.harmony,
            "preferences": bundle.preferences,
            "reuse": bundle.reused,
        },
        "reused_products": reused,
        "lines": list(lines.values()),
        "compatibility": bundle.report,
        "selections": sorted(
            [
                {
                    "slot": option.slot_index,
                    "product_id": option.product.product_id,
                    "name": option.product.name,
                    "category": option.product.category,
                    "listing_id": option.listing_id,
                    "owned_product_id": None
                    if option.listing_id
                    else option.product.id,
                    "attributes": option.product.attributes,
                }
                for option in bundle.options
            ],
            key=lambda item: item["slot"],
        ),
    }


def optimize(
    db: Session,
    owner: UUID,
    data: OptimizationInput,
    *,
    baseline=False,
    fixed_components=(),
    fixed_sellers=(),
    preferred_products=None,
    allowed_by_slot=None,
):
    started = perf_counter()
    if any(category_spec(slot.category).domain != data.domain for slot in data.slots):
        raise HTTPException(422, "Every item must belong to the chosen kind of setup")
    room = data.room
    retained = list(fixed_components)
    if data.configuration_id:
        saved = find_private(db, Configuration, owner, data.configuration_id)
        if saved.domain != data.domain:
            raise HTTPException(
                422, "The saved room or PC does not match the kind of setup"
            )
        existing = members(db, saved)
        if not data.replace_owned_product_ids <= {item.id for item in existing}:
            raise HTTPException(
                404,
                "An item you wanted to replace is no longer in the saved room or PC",
            )
        retained.extend(
            item for item in existing if item.id not in data.replace_owned_product_ids
        )
        room = room or RoomConstraints(**saved.requirements)
    room = room or RoomConstraints()
    if len(retained) + len(data.slots) > 30:
        raise HTTPException(422, "A setup can hold at most 30 products")

    categories = {slot.category for slot in data.slots}
    listing_allowlist = (
        {key for keys in allowed_by_slot.values() for key in keys}
        if allowed_by_slot is not None
        else None
    )
    listed, captured = (
        offers(db, data, categories, listing_allowlist=listing_allowlist)
        if categories
        else ({}, {})
    )
    personal = defaultdict(list)
    if (
        data.reuse_owned or any(slot.owned_product_id for slot in data.slots)
    ) and categories:
        keep = {item.id for item in retained} | data.replace_owned_product_ids
        rows = db.scalars(
            select(OwnedProduct)
            .where(
                OwnedProduct.owner_id == owner,
                OwnedProduct.category.in_(categories),
                OwnedProduct.id.not_in(keep),
            )
            .order_by(OwnedProduct.id)
        )
        for item in rows:
            personal[item.category].append(Option(owned_component(item)))

    pools, availability = [], []
    for index, slot in enumerate(data.slots):
        candidates = []
        placement = slot.placement.model_dump()
        required = {**room.must_match.get(slot.category, {}), **slot.must_match}
        for option in [*personal[slot.category], *listed[slot.category]]:
            if (
                allowed_by_slot is not None
                and option.listing_id
                and option.listing_id not in allowed_by_slot.get(index + 1, set())
            ):
                continue
            if slot.owned_product_id and (
                option.listing_id or option.product.id != slot.owned_product_id
            ):
                continue
            if (
                not data.reuse_owned
                and not slot.owned_product_id
                and option.listing_id is None
            ):
                continue
            if slot.product_id and option.product.product_id != slot.product_id:
                continue
            if slot.listing_id and option.listing_id != slot.listing_id:
                continue
            attrs = option.product.attributes
            if matches(attrs, required) != len(required):
                continue
            identifier = (
                uuid5(NAMESPACE_URL, f"nexora:bundle:{index}:{option.listing_id}")
                if option.listing_id
                else option.product.id
            )
            product = replace(option.product, id=identifier, placement=placement)
            candidates.append(
                replace(
                    option,
                    product=product,
                    preferences=matches(attrs, slot.prefer)
                    + (
                        2
                        if preferred_products
                        and preferred_products.get(index + 1) == product.product_id
                        else 0
                    ),
                    slot_index=index + 1,
                )
            )
        pools.append(shortlist(candidates, data.priority, SLOT_LIMIT))
        availability.append(
            {
                "slot": index + 1,
                "category": slot.category,
                "candidates": len(pools[-1]),
                "matching_in_pool": len(candidates),
                "truncated": not captured[slot.category]
                or len(candidates) > SLOT_LIMIT,
            }
        )

    product_ids = linked_products(
        [*retained, *(option.product for pool in pools for option in pool)]
    )
    relations = defaultdict(list)
    for edge in graph.records(db, product_ids, outgoing=True):
        relations[edge.source_id].append(edge)

    def validate(items):
        edges = [edge for key in linked_products(items) for edge in relations[key]]
        return evaluate(data.domain, items, room, edges)

    bundles, diagnostics = (
        solve(pools, data, retained, validate)
        if baseline
        else solve_cp(
            pools, data, retained, room, validate, fixed_sellers=set(fixed_sellers)
        )
    )
    truncated = any(slot["truncated"] for slot in availability)
    if not baseline and truncated:
        diagnostics["solver_status"] = "FEASIBLE" if bundles else "UNKNOWN"
    complete = not diagnostics["branches_limited"] and not any(
        slot["truncated"] for slot in availability
    )
    status = "feasible" if bundles else "no_feasible_in_scope"
    if not bundles:
        if not complete:
            status = "search_limit_reached"
        elif diagnostics["missing_specifications"]:
            status = "insufficient_specifications"
    if bundles:
        relaxations = []
    else:
        relaxations = [
            "Nothing in stock matches one of the items. Loosen what it must be, or unlock it."
            for slot in availability
            if not slot["candidates"]
        ][:1]
        if diagnostics["missing_specifications"]:
            relaxations.append(
                "Some sizes or details are not published. Choose items with full details."
            )
        if diagnostics["frequent_conflicts"]:
            relaxations.append(
                "Some items clash. Change one of them, where it stands, or what it must be."
            )
        relaxations.append(
            "Raise the budget, allow a later delivery date, or allow more sellers."
        )
    return {
        "status": status,
        "solver_status": diagnostics.get(
            "solver_status", "FEASIBLE" if bundles else "UNKNOWN"
        ),
        "possible_relaxations": relaxations,
        "complete_within_scope": complete,
        "constraints": {
            "budget": format(data.budget, ".2f"),
            "max_delivery_days": data.max_delivery_days,
            "max_vendors": data.max_vendors,
            "priority": data.priority,
        },
        "slots": availability,
        "bundles": [bundle_view(bundle, retained) for bundle in bundles],
        "diagnostics": {
            **diagnostics,
            "solver_version": "dfs-1" if baseline else "cp-sat-2",
            "elapsed_ms": round((perf_counter() - started) * 1000, 2),
        },
    }
