from dataclasses import replace
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from nexora.catalog.models import Product
from nexora.catalog.service import catalogue_statement, product_views
from nexora.catalog.specifications import category_spec
from nexora.compatibility import furniture, graph, pc
from nexora.compatibility.evidence import Component, summary
from nexora.compatibility.models import (
    Configuration,
    ConfigurationItem,
    OwnedProduct,
    Relationship,
)
from nexora.compatibility.schemas import (
    ChangeInput,
    CheckInput,
    ConfigurationInput,
    OwnedInput,
    RoomConstraints,
)


def find_private(db: Session, table, owner: UUID, key: UUID, *, lock=False):
    statement = select(table).where(table.id == key, table.owner_id == owner)
    row = db.scalar(statement.with_for_update() if lock else statement)
    if row is None:
        raise HTTPException(404, "That item was not found in your account")
    return row


def canonical(db: Session, key: UUID):
    product = db.scalar(
        select(Product).where(Product.id == key, Product.status == "approved")
    )
    if product is None:
        raise HTTPException(404, "Product not found")
    return product_views(db, [product])[0]


def specifications(view):
    return {
        **view["attributes"],
        **({"model_name": view["model_name"]} if view["model_name"] else {}),
    }


def catalogue_component(view, placement=None):
    return Component(
        view["id"],
        view["name"],
        view["category"],
        specifications(view),
        view["id"],
        placement or {},
    )


def owned_view(item: OwnedProduct):
    return {
        "id": item.id,
        "product_id": item.product_id,
        "name": item.name,
        "category": item.category,
        "attributes": item.attributes,
        "photo_url": f"/api/v1/compatibility/owned/{item.id}/photo"
        if item.has_photo
        else None,
    }


def save_owned(
    db: Session, owner: UUID, data: OwnedInput, item: OwnedProduct | None = None
):
    view = (
        canonical(db, data.product_id)
        if data.product_id and (item is None or item.product_id != data.product_id)
        else None
    )
    linked_attributes = specifications(view) if view else {}
    category = (
        view["category"]
        if view
        else (item.category if data.product_id else data.category)
    )
    name = data.name or (view["name"] if view else item.name)
    category_spec(category)
    if (
        item
        and category != item.category
        and db.scalar(
            select(ConfigurationItem.owned_product_id)
            .where(ConfigurationItem.owned_product_id == item.id)
            .limit(1)
        )
        is not None
    ):
        raise HTTPException(
            409,
            "Take this item out of its room or PC before you change what kind of item it is",
        )
    if item is None:
        item = OwnedProduct(owner_id=owner)
        db.add(item)
    item.name, item.category, item.product_id = name, category, data.product_id
    item.attributes = {**linked_attributes, **data.attributes}
    db.flush()
    return owned_view(item)


def owned_component(item: OwnedProduct, placement=None):
    return Component(
        item.id,
        item.name,
        item.category,
        item.attributes,
        item.product_id,
        placement or {},
    )


def linked_products(items: list[Component]) -> set[UUID]:
    return {item.product_id for item in items if item.product_id}


def members(db: Session, configuration: Configuration):
    return [
        owned_component(item, row.placement)
        for row, item in db.execute(
            select(ConfigurationItem, OwnedProduct)
            .join(OwnedProduct, OwnedProduct.id == ConfigurationItem.owned_product_id)
            .where(
                ConfigurationItem.configuration_id == configuration.id,
                ConfigurationItem.owner_id == configuration.owner_id,
                OwnedProduct.owner_id == configuration.owner_id,
            )
            .order_by(OwnedProduct.name, OwnedProduct.id)
        )
    ]


def config_view(row: Configuration, items: list[Component]):
    return {
        "id": row.id,
        "name": row.name,
        "domain": row.domain,
        "requirements": row.requirements,
        "items": [
            {"owned_product_id": item.id, "placement": item.placement} for item in items
        ],
    }


def save_config(
    db: Session, owner: UUID, data: ConfigurationInput, row: Configuration | None = None
):
    member_ids = {item.owned_product_id for item in data.items}
    if len(member_ids) != len(data.items):
        raise HTTPException(422, "Each item can be added only once")
    items = db.scalars(
        select(OwnedProduct)
        .where(OwnedProduct.id.in_(member_ids), OwnedProduct.owner_id == owner)
        .order_by(OwnedProduct.id)
        .with_for_update()
    ).all()
    if len(items) != len(member_ids):
        raise HTTPException(404, "One of these items is no longer in your account")
    if any(category_spec(item.category).domain != data.domain for item in items):
        raise HTTPException(422, "Furniture goes in a room, and PC parts go in a PC")
    if row is None:
        row = Configuration(owner_id=owner)
        db.add(row)
    row.name, row.domain, row.requirements = (
        data.name,
        data.domain,
        data.requirements.model_dump(),
    )
    db.flush()
    db.execute(
        delete(ConfigurationItem).where(ConfigurationItem.configuration_id == row.id)
    )
    db.add_all(
        ConfigurationItem(
            configuration_id=row.id,
            owner_id=owner,
            owned_product_id=item.owned_product_id,
            placement=item.placement.model_dump(),
        )
        for item in data.items
    )
    db.flush()
    return config_view(row, members(db, row))


def evaluate(domain, items, requirements, edges):
    findings = (
        pc.validate(items)
        if domain == "pc"
        else furniture.validate(items, requirements)
    )
    findings.extend(graph.configuration_findings(items, edges))
    unresolved = {
        key
        for finding in findings
        if finding.status != "compatible"
        for key in finding.items
    }
    checked = {
        key
        for finding in findings
        if finding.status == "compatible"
        for key in finding.items
    }
    return {
        "status": summary(findings),
        "findings": findings,
        "violations": [
            finding for finding in findings if finding.status == "incompatible"
        ],
        "missing_information": sorted(
            {value for finding in findings for value in finding.missing}
        ),
        "reusable_items": [
            item.id for item in items if item.id in checked - unresolved
        ],
        "preferences": furniture.preferences(items, requirements)
        if domain == "home"
        else [],
    }


def configuration_report(db: Session, row: Configuration, items: list[Component]):
    return evaluate(
        row.domain,
        items,
        RoomConstraints(**row.requirements),
        graph.records(db, linked_products(items), outgoing=True),
    )


def save_relationship(db: Session, data):
    if data.source_id == data.target_id:
        raise HTTPException(422, "Choose two different products")
    source, target = data.source_id, data.target_id
    canonical(db, source)
    canonical(db, target)
    if data.kind in graph.SYMMETRIC:
        source, target = sorted([source, target])
    row = db.scalar(
        insert(Relationship)
        .values(
            source_id=source,
            target_id=target,
            kind=data.kind,
            explanation=data.explanation,
        )
        .on_conflict_do_update(
            index_elements=[
                Relationship.source_id,
                Relationship.target_id,
                Relationship.kind,
            ],
            set_={"explanation": data.explanation},
        )
        .returning(Relationship)
    )
    return graph.edge_view(row)


def available_candidates(db, category):
    statement, price_rows = catalogue_statement(
        db,
        search="",
        category=category,
        domain=None,
        minimum=None,
        maximum=None,
        available=True,
        filters=[],
    )
    rows = db.execute(
        statement.where(price_rows.c.price.is_not(None))
        .order_by(price_rows.c.price, Product.id)
        .limit(101)
    ).all()
    views = product_views(
        db, [row[0] for row in rows[:100]], {row[0].id: row[1] for row in rows[:100]}
    )
    return views, len(rows) > 100


def replacement_candidates(db, row, items, original, edges):
    views, truncated = available_candidates(db, original.category)
    requirements = RoomConstraints(**row.requirements)
    other_items = [item for item in items if item.id != original.id]
    remaining = [view for view in views if view["id"] not in linked_products(items)]
    candidate_edges = graph.records(
        db, {view["id"] for view in remaining}, outgoing=True
    )
    curated = graph.records(db, {original.product_id}) if original.product_id else []
    qualified = []
    unknown_count = 0
    for view in remaining:
        candidate = catalogue_component(view, original.placement)
        report = evaluate(
            row.domain,
            [*other_items, candidate],
            requirements,
            [*edges, *candidate_edges],
        )
        if report["status"] == "unknown":
            unknown_count += 1
        if report["status"] == "compatible":
            relationships = [
                graph.edge_view(edge)
                for edge in curated
                if (
                    edge.kind == "replaces"
                    and edge.source_id == candidate.product_id
                    or edge.kind == "alternative_to"
                    and candidate.product_id in {edge.source_id, edge.target_id}
                )
            ]
            qualified.append(
                {
                    "product_id": view["id"],
                    "slug": view["slug"],
                    "name": view["name"],
                    "price": view["from_price"],
                    "relationships": relationships,
                    "status": "compatible",
                }
            )
    qualified.sort(key=lambda item: not item["relationships"])
    return {
        "candidates": qualified[:12],
        "tested": len(remaining),
        "unknown_count": unknown_count,
        "truncated": truncated or len(qualified) > 12,
    }


def impact(db: Session, row: Configuration, data: ChangeInput):
    items = members(db, row)
    original = next((item for item in items if item.id == data.owned_product_id), None)
    if original is None:
        raise HTTPException(404, "That item is not in this room or PC")
    changed = None
    if data.replacement_product_id:
        changed = catalogue_component(
            canonical(db, data.replacement_product_id), original.placement
        )
        if changed.category != original.category:
            raise HTTPException(422, "Choose a replacement in the same category")
    elif data.attributes is not None:
        changed = replace(
            original, attributes={**original.attributes, **data.attributes}
        )
    current = [item for item in items if item.id != original.id]
    if changed:
        current.append(changed)
    before = configuration_report(db, row, items)
    after = configuration_report(db, row, current)
    affected, relationships = graph.affected_products(
        db, original.product_id, linked_products(items)
    )
    # Recheck all rule participants involving the changed component and graph dependants.
    changed_ids = {original.id, changed.id} if changed else {original.id}
    revalidate = {item.id for item in current if item.product_id in affected}
    for finding in [*before["findings"], *after["findings"]]:
        if changed_ids.intersection(finding.items):
            revalidate.update(finding.items)
    violation_keys = {
        (finding.rule, frozenset(finding.items), finding.explanation)
        for finding in before["violations"]
    }
    introduced = [
        finding
        for finding in after["violations"]
        if (finding.rule, frozenset(finding.items), finding.explanation)
        not in violation_keys
    ]
    return {
        "before_status": before["status"],
        "after": after,
        "affected_relationships": relationships,
        "revalidate_items": sorted(
            revalidate.intersection({item.id for item in current})
        ),
        "new_conflicts": introduced,
        **replacement_candidates(
            db, row, items, original, graph.records(db, linked_products(current))
        ),
    }


def check_products(db: Session, data: CheckInput, owner: UUID | None) -> dict:
    """Check PC parts against each other. Furniture has no pairwise fit rule."""
    parts = [
        catalogue_component(canonical(db, key))
        for key in dict.fromkeys(data.product_ids)
    ]
    chosen = {part.id for part in parts}
    parts = [part for part in parts if category_spec(part.category).domain == "pc"]
    if data.include_owned and owner is not None and parts:
        # A part being considered takes the place of an owned part of its kind.
        replaced = {part.category for part in parts}
        parts.extend(
            owned_component(item)
            for item in db.scalars(
                select(OwnedProduct)
                .where(OwnedProduct.owner_id == owner)
                .order_by(OwnedProduct.name, OwnedProduct.id)
            )
            if category_spec(item.category).domain == "pc"
            and item.category not in replaced
        )
    names = {part.id: part for part in parts}
    report = evaluate(
        "pc",
        parts,
        RoomConstraints(),
        graph.records(db, linked_products(parts), outgoing=True),
    )
    # Missing parts of a full build are not a problem between these products.
    findings = [
        finding
        for finding in report["findings"]
        if len(finding.items) > 1 and chosen.intersection(finding.items)
    ]
    return {
        "status": summary(findings) if findings else "not_checked",
        "checked": [
            {"id": part.id, "name": part.name, "owned": part.id not in chosen}
            for part in parts
        ],
        "findings": [
            {
                "rule": finding.rule,
                "status": finding.status,
                "explanation": finding.explanation,
                "items": [
                    {
                        "id": key,
                        "name": names[key].name,
                        "category": names[key].category,
                        "values": finding.attributes.get(str(key), {}),
                    }
                    for key in finding.items
                    if key in names
                ],
                "missing": finding.missing,
            }
            for finding in sorted(
                findings,
                key=lambda finding: ("incompatible", "unknown", "compatible").index(
                    finding.status
                ),
            )
        ],
    }
