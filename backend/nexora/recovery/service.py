"""Plan coordinated substitutions using the same hard constraints as checkout."""

from collections import Counter
from decimal import Decimal
from hashlib import sha256
from json import dumps
from time import perf_counter
from uuid import UUID, uuid4, uuid5

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import func, select

from nexora.bundles.schemas import OptimizationInput, Slot
from nexora.bundles.service import optimize
from nexora.catalog.models import Category, Product, ProductAttribute, SellerListing
from nexora.catalog.service import offer_query, offer_view
from nexora.commerce import service as commerce
from nexora.commerce.models import Checkout
from nexora.commerce.schemas import CheckoutInput
from nexora.compatibility.evidence import Component
from nexora.compatibility.schemas import RoomConstraints
from nexora.identity.models import SellerProfile
from nexora.missions import service as missions
from nexora.missions.models import BundleVersion, Purchase
from nexora.missions.schemas import Requirements
from nexora.recovery.models import RecoveryProposal
from nexora.twins.projection import COMMITTED, project

ACTIVE = {
    "APPROVED",
    "AWAITING_APPROVAL",
    "PURCHASING",
    "PARTIALLY_FULFILLED",
    "AT_RISK",
}
APPEARANCE = ("colour", "material", "texture", "style")


def fingerprint(value):
    return sha256(
        dumps(jsonable_encoder(value), sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def split(snapshot):
    items = [item for item in snapshot["items"] if item["slot"] is not None]
    fixed = [item for item in items if item["status"] in COMMITTED | {"owned"}]
    outstanding = [item for item in items if item not in fixed]
    return fixed, outstanding


def basis(db, snapshot):
    _, outstanding = split(snapshot)
    categories = {item["category"] for item in outstanding}
    rows = (
        db.execute(
            offer_query()
            .join(Category, Product.category_id == Category.id)
            .where(Category.slug.in_(categories), SellerProfile.status == "approved")
            .order_by(SellerListing.id)
        ).all()
        if categories
        else []
    )
    # Stable comparison includes competing offers, not just the disrupted offer.
    offerings = [offer_view(row) for row in rows]
    products = {row[2].id for row in rows}
    specs = list(
        db.execute(
            select(
                ProductAttribute.product_id,
                ProductAttribute.name,
                ProductAttribute.value,
            )
            .where(ProductAttribute.product_id.in_(products))
            .order_by(ProductAttribute.product_id, ProductAttribute.name)
        )
    )
    material = {
        key: value for key, value in snapshot.items() if key != "event_sequence"
    }
    return fingerprint(
        [material, offerings, [list(row) for row in specs], missions.today()]
    )


def fixed_components(mission, fixed):
    return [
        Component(
            UUID(item["owned_product_id"])
            if item.get("owned_product_id")
            else uuid5(mission.id, f"fixed:{item['slot']}"),
            item["name"],
            item["category"],
            item["attributes"],
            UUID(item["product_id"]) if item.get("product_id") else None,
            item["placement"],
        )
        for item in fixed
    ]


def plan_recovery(db, mission, snapshot, locked=None):
    fixed, outstanding = split(snapshot)
    requirements = Requirements(**snapshot["requirements"])
    days = (mission.deadline - missions.today()).days
    remaining = Decimal(snapshot["budget"]["remaining"])
    if not outstanding or days < 1 or remaining < 0 or not snapshot["plan_version"]:
        return {
            "solver_status": "INFEASIBLE",
            "bundles": [],
            "reason": "No outstanding slot can be recovered within the current deadline and spending limit.",
        }
    if any(
        item["code"] in {"configuration_missing", "owned_missing", "owned_changed"}
        for item in snapshot["risks"]
    ):
        return {
            "solver_status": "UNKNOWN",
            "bundles": [],
            "reason": "Review the changed owned products or configuration before recovering.",
        }
    slots, preferred = [], {}
    for index, item in enumerate(outstanding, 1):
        slot = requirements.slots[item["slot"] - 1]
        if item.get("product_id"):
            preferred[index] = UUID(item["product_id"])
        previous = item.get("attributes", {})
        extra = {key: previous[key] for key in APPEARANCE if key in previous}
        values = {**slot.model_dump(), "prefer": {**extra, **slot.prefer}}
        if locked:
            choice = locked[index - 1]
            values.update(
                product_id=choice["product_id"],
                listing_id=choice["listing_id"],
                owned_product_id=choice["owned_product_id"],
            )
        slots.append(Slot.model_validate(values))
    sellers = {
        UUID(item["planned_offer"]["seller_id"])
        for item in fixed
        if item["status"] in COMMITTED and item.get("planned_offer")
    }
    data = OptimizationInput(
        domain=mission.domain,
        configuration_id=requirements.configuration_id,
        replace_owned_product_ids=requirements.replace_owned_product_ids,
        reuse_owned=requirements.reuse_owned,
        budget=remaining,
        max_delivery_days=min(days, 60),
        max_vendors=requirements.max_vendors,
        allowed_seller_ids=requirements.allowed_seller_ids,
        priority="preferences",
        room=RoomConstraints(**snapshot["room"]) if mission.domain == "home" else None,
        slots=slots,
        limit=3,
    )
    result = optimize(
        db,
        mission.owner_id,
        data,
        fixed_components=fixed_components(mission, fixed),
        fixed_sellers=sellers,
        preferred_products=preferred,
    )
    for bundle in result["bundles"]:
        for choice in bundle["selections"]:
            choice["slot"] = outstanding[choice["slot"] - 1]["slot"]
        bundle["preserved_slots"] = [item["slot"] for item in fixed]
        bundle["changes"] = [
            {
                "slot": choice["slot"],
                "previous_product": old.get("name"),
                "new_product": choice["name"],
                "same_product": str(choice["product_id"]) == str(old.get("product_id")),
                "matched_appearance": sum(
                    choice["attributes"].get(key) == old.get("attributes", {}).get(key)
                    for key in APPEARANCE
                    if key in old.get("attributes", {})
                ),
            }
            for old, choice in zip(outstanding, bundle["selections"], strict=True)
        ]
    return jsonable_encoder(result)


def proposals(db, mission):
    return db.scalars(
        select(RecoveryProposal)
        .where(RecoveryProposal.mission_id == mission.id)
        .order_by(RecoveryProposal.number.desc())
    ).all()


def generate(db, mission, revision, snapshot):
    if (
        mission.state not in ACTIVE
        or not snapshot["plan_version"]
        or not snapshot["risks"]
    ):
        for old in proposals(db, mission):
            if old.state in {"proposed", "approved"}:
                old.state = "stale"
        return None
    key = basis(db, snapshot)
    current = db.scalar(
        select(RecoveryProposal).where(
            RecoveryProposal.mission_id == mission.id, RecoveryProposal.basis == key
        )
    )
    if current:
        return current
    started = perf_counter()
    result = plan_recovery(db, mission, snapshot)
    previous = proposals(db, mission)
    for old in previous:
        if old.state in {"proposed", "approved"}:
            old.state = "stale"
    row = RecoveryProposal(
        mission_id=mission.id,
        number=previous[0].number + 1 if previous else 1,
        basis=key,
        twin_revision=revision,
        state="proposed" if result["bundles"] else "unavailable",
        snapshot={
            "risks": snapshot["risks"],
            "affected_dependencies": snapshot["affected_dependencies"],
            "result": result,
            "elapsed_ms": round((perf_counter() - started) * 1000, 2),
        },
    )
    db.add(row)
    db.flush()
    missions.event(
        db,
        mission,
        "RecoveryProposed",
        {
            "proposal": row.number,
            "solver_status": result["solver_status"],
            "alternatives": len(result["bundles"]),
        },
        dedupe=f"recovery:{row.number}",
    )
    return row


def view(row):
    return {
        "id": row.id,
        "number": row.number,
        "state": row.state,
        "twin_revision": row.twin_revision,
        "created_at": row.created_at,
        "approved_alternative": row.approved_alternative,
        "applied_version": row.applied_version,
        "checkout_id": row.checkout_id,
        **row.snapshot,
    }


def find(db, mission, number):
    row = db.scalar(
        select(RecoveryProposal).where(
            RecoveryProposal.mission_id == mission.id, RecoveryProposal.number == number
        )
    )
    if not row:
        raise HTTPException(404, "Recovery proposal not found")
    return row


def ensure_current(db, mission, row):
    snapshot = project(db, mission)
    if mission.state not in ACTIVE or basis(db, snapshot) != row.basis:
        raise HTTPException(
            409, "The recovery basis changed. Wait for a fresh proposal."
        )
    return snapshot


def approve(db, mission, row, number):
    if row.state != "proposed" or not 1 <= number <= len(
        row.snapshot["result"]["bundles"]
    ):
        raise HTTPException(409, "Select an available recovery alternative")
    ensure_current(db, mission, row)
    row.state, row.approved_alternative = "approved", number
    missions.event(
        db, mission, "RecoveryApproved", {"proposal": row.number, "alternative": number}
    )


def reject(db, mission, row):
    if row.state not in {"proposed", "approved"}:
        raise HTTPException(409, "This recovery proposal cannot be rejected")
    row.state = "rejected"
    missions.event(db, mission, "RecoveryRejected", {"proposal": row.number})


def allocation_identity(bundle):
    return fingerprint([bundle["selections"], bundle["lines"]])


def merge_bundle(snapshot, replacement, original):
    fixed, _ = split(snapshot)
    preserved = [
        item
        for item in original["selections"]
        if item["slot"] in {slot["slot"] for slot in fixed}
    ]
    committed = Counter(
        item["listing_id"]
        for item in fixed
        if item["status"] in COMMITTED and item["listing_id"]
    )
    lines = {line["listing_id"]: {**line} for line in replacement["lines"]}
    for line in original["lines"]:
        quantity = committed[line["listing_id"]]
        if quantity:
            placed = lines.get(line["listing_id"])
            combined = quantity + (placed["quantity"] if placed else 0)
            if placed and placed["unit_price"] != line["unit_price"]:
                # A shared listing may have changed price after the first purchase.
                # The linked orders retain their separate actual monetary evidence.
                subtotal = Decimal(line["unit_price"]) * quantity + Decimal(
                    placed["subtotal"]
                )
            else:
                subtotal = Decimal(line["unit_price"]) * combined
            lines[line["listing_id"]] = {
                **(placed or line),
                "quantity": combined,
                "subtotal": format(subtotal, ".2f"),
            }
    owned = {item["id"]: item for item in original["reused_products"]}
    committed_ids = {
        str(uuid5(UUID(snapshot["mission_id"]), f"fixed:{item['slot']}"))
        for item in fixed
        if item["status"] in COMMITTED
    }
    owned.update(
        {
            item["id"]: item
            for item in replacement["reused_products"]
            if item["id"] not in committed_ids
        }
    )
    return {
        **replacement,
        "selections": sorted(
            [*preserved, *replacement["selections"]], key=lambda item: item["slot"]
        ),
        "lines": list(lines.values()),
        "cost": format(
            sum((Decimal(line["subtotal"]) for line in lines.values()), Decimal(0)),
            ".2f",
        ),
        "reused_products": list(owned.values()),
    }


def apply(db, mission, row, data):
    if row.state == "applied":
        if row.idempotency_key != data.idempotency_key:
            raise HTTPException(409, "Recovery was already applied")
        if row.checkout_id:
            scope = f"recovery:{mission.id}:{row.number}"
            if not data.address_id or db.get(
                Checkout, row.checkout_id
            ).request_hash != commerce.checkout_request_hash(
                CheckoutInput(
                    address_id=data.address_id,
                    idempotency_key=data.idempotency_key,
                    quote=commerce.fingerprint(scope),
                    simulation="success",
                ),
                scope,
            ):
                raise HTTPException(
                    409, "The recovery idempotency key belongs to a different request"
                )
        return view(row)
    if row.state != "approved":
        raise HTTPException(
            409, "Explicitly approve the recovery proposal before applying it"
        )
    snapshot = ensure_current(db, mission, row)
    replacement = row.snapshot["result"]["bundles"][row.approved_alternative - 1]
    current = plan_recovery(db, mission, snapshot, locked=replacement["selections"])
    if not any(
        allocation_identity(bundle) == allocation_identity(replacement)
        for bundle in current["bundles"]
    ):
        raise HTTPException(
            409, "The proposed allocation is no longer compatible or available"
        )
    original = missions.version_for(db, mission, snapshot["plan_version"]).snapshot[
        "bundle"
    ]
    merged = merge_bundle(snapshot, replacement, original)
    number = (
        db.scalar(
            select(func.max(BundleVersion.number)).where(
                BundleVersion.mission_id == mission.id
            )
        )
        or 0
    ) + 1
    version = BundleVersion(
        mission_id=mission.id,
        number=number,
        revision=mission.revision,
        generation=uuid4(),
        reason=f"Approved recovery proposal {row.number}",
        solver_status=current["solver_status"],
        snapshot=jsonable_encoder(
            {
                "bundle": merged,
                "result": {
                    key: value for key, value in current.items() if key != "bundles"
                },
                "requirements": mission.requirements,
                "budget": mission.budget,
                "deadline": mission.deadline,
            }
        ),
    )
    db.add(version)
    if replacement["lines"]:
        if not data.address_id:
            raise HTTPException(
                422,
                "Select a delivery address and explicitly confirm the simulated purchase",
            )
        scope = f"recovery:{mission.id}:{row.number}"
        checkout = commerce.checkout_allocations(
            db,
            mission.owner_id,
            CheckoutInput(
                address_id=data.address_id,
                idempotency_key=data.idempotency_key,
                quote=commerce.fingerprint(scope),
                simulation="success",
            ),
            approved_lines=replacement["lines"],
            approval_scope=scope,
            spend_limit=Decimal(snapshot["budget"]["remaining"]),
            max_days=min(60, (mission.deadline - missions.today()).days),
        )
        row.checkout_id = checkout["id"]
        db.add(
            Purchase(
                mission_id=mission.id,
                checkout_id=checkout["id"],
                bundle_version=number,
                idempotency_key=data.idempotency_key,
            )
        )
        missions.event(
            db,
            mission,
            "BudgetReserved",
            {"amount": replacement["cost"], "version": number},
        )
        missions.event(
            db,
            mission,
            "BudgetConfirmed",
            {"amount": replacement["cost"], "checkout": checkout["id"]},
        )
        for order in checkout["order_ids"]:
            missions.event(
                db,
                mission,
                "OrderPlaced",
                {"order_id": order, "version": number},
                dedupe=f"placed:{order}",
            )
    mission.approved_version = number
    if mission.state == "AWAITING_APPROVAL":
        missions.move(db, mission, "APPROVED")
    if mission.state == "APPROVED":
        missions.move(db, mission, "PURCHASING")
    missions.event(
        db,
        mission,
        "BundleGenerated",
        {"version": number, "generation": version.generation, "reason": version.reason},
    )
    missions.event(
        db, mission, "BundleApproved", {"version": number, "cost": merged["cost"]}
    )
    row.state, row.applied_version, row.idempotency_key = (
        "applied",
        number,
        data.idempotency_key,
    )
    db.flush()
    missions.reconcile(db, mission)
    missions.event(
        db,
        mission,
        "RecoveryApplied",
        {"proposal": row.number, "version": number},
        dedupe=f"recovery-applied:{row.number}",
    )
    return view(row)
