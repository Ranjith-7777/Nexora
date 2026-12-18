"""Build a current mission twin from authoritative domain records."""

from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid5

from fastapi.encoders import jsonable_encoder
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexora.catalog.models import InventoryReservation, Product, SellerListing
from nexora.catalog.service import offer_query, offer_view, product_views
from nexora.compatibility import graph
from nexora.compatibility.evidence import Component
from nexora.compatibility.models import Configuration, OwnedProduct
from nexora.compatibility.schemas import RoomConstraints
from nexora.compatibility.service import (
    evaluate,
    members,
    owned_component,
    specifications,
)
from nexora.identity.models import SellerProfile
from nexora.missions import service as missions
from nexora.missions.models import BundleVersion, MissionEvent
from nexora.missions.schemas import Requirements

COMMITTED = {"ordered", "shipped", "fulfilled"}


def current_version(db, mission):
    if mission.approved_version:
        return missions.version_for(db, mission, mission.approved_version)
    newest = db.scalar(
        select(BundleVersion)
        .where(
            BundleVersion.mission_id == mission.id,
            BundleVersion.revision == mission.revision,
        )
        .order_by(BundleVersion.number.desc())
        .limit(1)
    )
    if not newest:
        return None
    return db.scalar(
        select(BundleVersion)
        .where(
            BundleVersion.mission_id == mission.id,
            BundleVersion.generation == newest.generation,
        )
        .order_by(BundleVersion.number)
        .limit(1)
    )


def risk(code, message, slot=None, product_id=None):
    return {"code": code, "message": message, "slot": slot, "product_id": product_id}


def project(db: Session, mission):
    now = datetime.now(UTC).date()
    requirements = Requirements(**mission.requirements)
    version = current_version(db, mission)
    bundle = version.snapshot["bundle"] if version else None
    orders = missions.linked_orders(db, mission)
    progress = {
        item["slot"]: item["status"]
        for item in missions.requirement_progress(db, mission, orders)
    }
    budget = missions.financials(db, mission, orders)
    selected = {item["slot"]: item for item in bundle["selections"]} if bundle else {}
    retained_ids = (
        {UUID(item["id"]) for item in bundle["reused_products"]} if bundle else set()
    )
    risks, items, components = [], [], []
    room = requirements.room
    saved = None
    if requirements.configuration_id:
        saved = db.scalar(
            select(Configuration).where(
                Configuration.id == requirements.configuration_id,
                Configuration.owner_id == mission.owner_id,
            )
        )
        if saved:
            room = room or RoomConstraints(**saved.requirements)
            for component in members(db, saved):
                if component.id in requirements.replace_owned_product_ids:
                    continue
                components.append(component)
                items.append(
                    {
                        "slot": None,
                        "name": component.name,
                        "category": component.category,
                        "owned_product_id": component.id,
                        "product_id": component.product_id,
                        "status": "owned",
                        "attributes": component.attributes,
                        "placement": component.placement,
                    }
                )
        else:
            risks.append(
                risk(
                    "configuration_missing",
                    "The saved configuration is no longer available.",
                )
            )
    room = room or RoomConstraints()
    current_owned = {
        item.id: item
        for item in db.scalars(
            select(OwnedProduct).where(
                OwnedProduct.owner_id == mission.owner_id,
                OwnedProduct.id.in_(retained_ids),
            )
        )
    }
    for owned_id in sorted(retained_ids - current_owned.keys()):
        risks.append(
            risk(
                "owned_missing",
                "A previously selected owned product has been removed.",
                product_id=None,
            )
        )
    listing_ids = {
        UUID(item["listing_id"]) for item in selected.values() if item["listing_id"]
    }
    offers = {
        row[0].id: (offer_view(row), row[0])
        for row in db.execute(
            offer_query().where(
                SellerListing.id.in_(listing_ids), SellerProfile.status == "approved"
            )
        )
    }
    product_ids = {
        UUID(item["product_id"]) for item in selected.values() if item["product_id"]
    }
    views = {
        view["id"]: view
        for view in product_views(
            db,
            list(
                db.scalars(
                    select(Product).where(
                        Product.id.in_(product_ids), Product.status == "approved"
                    )
                )
            ),
        )
    }
    lines = (
        {UUID(line["listing_id"]): line for line in bundle["lines"]} if bundle else {}
    )
    demand = Counter(
        UUID(item["listing_id"])
        for slot, item in selected.items()
        if item["listing_id"] and progress.get(slot) not in COMMITTED
    )
    for slot, specification in enumerate(requirements.slots, 1):
        choice = selected.get(slot)
        if not choice:
            items.append(
                {
                    "slot": slot,
                    "category": specification.category,
                    "status": "unplanned",
                    "placement": specification.placement.model_dump(),
                }
            )
            continue
        item = {
            **choice,
            "placement": specification.placement.model_dump(),
            "status": progress.get(slot, "pending"),
        }
        product_id = UUID(choice["product_id"]) if choice["product_id"] else None
        owned_id = (
            UUID(choice["owned_product_id"]) if choice["owned_product_id"] else None
        )
        if owned_id:
            owned = current_owned.get(owned_id)
            if owned:
                component = owned_component(owned, item["placement"])
                item.update(
                    status="owned", attributes=component.attributes, name=component.name
                )
                if (
                    component.attributes != choice["attributes"]
                    or component.product_id != product_id
                ):
                    risks.append(
                        risk(
                            "owned_changed",
                            "Owned product specifications changed since planning.",
                            slot,
                            product_id,
                        )
                    )
                components.append(component)
            else:
                item["status"] = "missing"
        else:
            listing_id = UUID(choice["listing_id"])
            planned = lines[listing_id]
            offer = offers.get(listing_id)
            if offer:
                observed, _ = offer
                item["observation"] = {
                    key: observed[key]
                    for key in (
                        "unit_price",
                        "available",
                        "on_hand",
                        "reserved",
                        "delivery_days",
                        "active",
                        "published",
                    )
                }
            else:
                observed = None
                item["observation"] = None
            item["planned_offer"] = planned
            if item["status"] == "cancelled":
                risks.append(
                    risk(
                        "order_cancelled",
                        "The purchase satisfying this requirement was cancelled.",
                        slot,
                        product_id,
                    )
                )
            if item["status"] not in COMMITTED and mission.state not in {
                "FULFILLED",
                "CANCELLED",
            }:
                if not observed or not observed["active"] or not observed["published"]:
                    risks.append(
                        risk(
                            "offer_unavailable",
                            "The selected seller offer is unavailable.",
                            slot,
                            product_id,
                        )
                    )
                elif observed["available"] < demand[listing_id]:
                    risks.append(
                        risk(
                            "out_of_stock",
                            "Available stock is below the outstanding requirement quantity.",
                            slot,
                            product_id,
                        )
                    )
                if observed:
                    if Decimal(observed["unit_price"]) > Decimal(planned["unit_price"]):
                        risks.append(
                            risk(
                                "price_increased",
                                "The current seller price exceeds the recorded plan price.",
                                slot,
                                product_id,
                            )
                        )
                    if observed["delivery_days"] > (mission.deadline - now).days:
                        risks.append(
                            risk(
                                "delivery_estimate",
                                "Current delivery estimate exceeds the mission deadline.",
                                slot,
                                product_id,
                            )
                        )
            view = views.get(product_id)
            attributes = (
                choice["attributes"]
                if item["status"] in COMMITTED
                else specifications(view)
                if view
                else choice["attributes"]
            )
            if (
                view
                and item["status"] not in COMMITTED
                and attributes != choice["attributes"]
            ):
                risks.append(
                    risk(
                        "specifications_changed",
                        "Catalogue specifications changed since planning.",
                        slot,
                        product_id,
                    )
                )
            components.append(
                Component(
                    uuid5(mission.id, str(slot)),
                    choice["name"],
                    choice["category"],
                    attributes,
                    product_id,
                    item["placement"],
                )
            )
            item["attributes"] = attributes
        items.append(item)

    open_cost = Decimal(0)
    for listing, quantity in demand.items():
        if listing in offers:
            open_cost += Decimal(offers[listing][0]["unit_price"]) * quantity
    if open_cost > Decimal(budget["remaining"]):
        risks.append(
            risk(
                "budget_exceeded",
                "Current outstanding offer prices exceed the remaining budget.",
            )
        )
    if mission.deadline < now and mission.state not in {"FULFILLED", "CANCELLED"}:
        risks.append(
            risk("deadline_passed", "The mission delivery deadline has passed.")
        )
    reservations = list(
        db.scalars(
            select(InventoryReservation)
            .where(
                InventoryReservation.user_id == mission.owner_id,
                InventoryReservation.listing_id.in_(listing_ids),
                InventoryReservation.state.in_(["active", "expired"]),
            )
            .order_by(InventoryReservation.id)
        )
    )
    reservation_views = []
    instant = datetime.now(UTC)
    for entry in reservations:
        expired = entry.state == "expired" or entry.expires_at <= instant
        reservation_views.append(
            {
                "id": entry.id,
                "listing_id": entry.listing_id,
                "quantity": entry.quantity,
                "state": "expired" if expired else "active",
                "expires_at": entry.expires_at,
            }
        )
        if expired and entry.listing_id in demand:
            risks.append(
                risk(
                    "reservation_expired",
                    "A reservation for an outstanding selected offer expired.",
                )
            )
    keys = {item.product_id for item in components if item.product_id}
    relationships = graph.records(db, keys)
    report = (
        evaluate(mission.domain, components, room, relationships)
        if components
        else None
    )
    if report and report["status"] != "compatible" and bundle:
        risks.append(
            risk(
                "compatibility_changed",
                "The currently observed configuration is not verified compatible.",
            )
        )
    affected = {}
    for product_id in sorted(
        {item["product_id"] for item in risks if item["product_id"]}, key=str
    ):
        dependents, edges = graph.affected_products(db, product_id, keys)
        affected[str(product_id)] = {
            "products": sorted(dependents),
            "relationships": edges,
        }
    return jsonable_encoder(
        {
            "mission_id": mission.id,
            "title": mission.title,
            "domain": mission.domain,
            "state": mission.state,
            "mission_revision": mission.revision,
            "plan_version": version.number if version else None,
            "approved_version": mission.approved_version,
            "deadline": mission.deadline,
            "event_sequence": db.scalar(
                select(func.max(MissionEvent.sequence)).where(
                    MissionEvent.mission_id == mission.id
                )
            ),
            "requirements": requirements.model_dump(mode="json"),
            "room": room.model_dump(mode="json"),
            "items": items,
            "budget": budget,
            "outstanding_observed_cost": format(open_cost, ".2f"),
            "orders": [
                {
                    "id": order.id,
                    "status": order.status,
                    "delivery_days": order.delivery_days,
                }
                for order in orders
            ],
            "reservations": reservation_views,
            "relationships": [graph.edge_view(edge) for edge in relationships],
            "compatibility": report,
            "risks": risks,
            "affected_dependencies": affected,
        }
    )
