import re
from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid4

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from nexora.bundles.schemas import OptimizationInput, Slot
from nexora.bundles.service import optimize
from nexora.catalog.specifications import category_spec
from nexora.commerce import service as commerce
from nexora.commerce.models import Checkout, Order, OrderItem, Payment
from nexora.commerce.schemas import CheckoutInput
from nexora.compatibility import pc
from nexora.compatibility.models import Configuration, OwnedProduct
from nexora.compatibility.service import canonical, find_private
from nexora.intelligence.lexical import PHRASES
from nexora.missions.models import BundleVersion, Mission, MissionEvent, Purchase
from nexora.missions.schemas import MissionInput, Requirements

TRANSITIONS = {
    "DRAFT": {"PLANNING", "CANCELLED"},
    "PLANNING": {"DRAFT", "AWAITING_APPROVAL", "FAILED"},
    "AWAITING_APPROVAL": {"DRAFT", "PLANNING", "APPROVED", "CANCELLED"},
    "APPROVED": {"DRAFT", "PLANNING", "PURCHASING", "FULFILLED", "CANCELLED"},
    "PURCHASING": {"PARTIALLY_FULFILLED", "FULFILLED", "AT_RISK", "FAILED"},
    "PARTIALLY_FULFILLED": {"FULFILLED", "AT_RISK"},
    "AT_RISK": {"PURCHASING", "PARTIALLY_FULFILLED", "FULFILLED", "CANCELLED"},
    "FAILED": {"DRAFT", "PLANNING", "CANCELLED"},
    "FULFILLED": set(),
    "CANCELLED": set(),
}
EDITABLE = {"DRAFT", "AWAITING_APPROVAL", "APPROVED", "FAILED"}


def today():
    return datetime.now(UTC).date()


def mission_for(db: Session, owner, mission_id, *, write=False):
    return find_private(db, Mission, owner, mission_id, lock=write)


def event(db, mission, kind, details=None, *, dedupe=None):
    previous = (
        db.scalar(
            select(func.max(MissionEvent.sequence)).where(
                MissionEvent.mission_id == mission.id
            )
        )
        or 0
    )
    db.execute(
        insert(MissionEvent)
        .values(
            mission_id=mission.id,
            kind=kind,
            details=jsonable_encoder(details or {}),
            dedupe_key=dedupe,
            sequence=previous + 1,
        )
        .on_conflict_do_nothing(
            index_elements=[MissionEvent.mission_id, MissionEvent.dedupe_key]
        )
    )


def move(db, mission, state):
    if mission.state == state:
        return
    if state not in TRANSITIONS[mission.state]:
        raise HTTPException(409, "This setup is at a stage where that is not possible")
    previous = mission.state
    mission.state = state
    event(db, mission, "StateChanged", {"from": previous, "to": state})


def infer_slots(domain, intent):
    if domain == "pc" and re.search(
        r"\b(?:gaming pc|desktop pc|workstation|computer build)\b", intent, re.I
    ):
        return [
            Slot(category=category)
            for category in (*pc.CORE, "storage", "graphics-cards")
        ]
    matches = []
    for category, terms in PHRASES.items():
        if category_spec(category).domain != domain:
            continue
        match = re.search(rf"\b(?:{terms})\b", intent, re.I)
        if match:
            matches.append((match.start(), category))
    return [Slot(category=category) for _, category in sorted(matches)[:8]]


def ensure_editable(mission):
    if mission.state not in EDITABLE:
        raise HTTPException(
            409, "This setup can no longer be changed because it was ordered or closed"
        )


def verify_requirements(db, owner, domain, requirements):
    if requirements.configuration_id:
        saved = find_private(db, Configuration, owner, requirements.configuration_id)
        if saved.domain != domain:
            raise HTTPException(
                422, "The saved room or PC must match the kind of setup"
            )
    if requirements.room and domain != "home":
        raise HTTPException(422, "Room sizes apply only to furniture")
    if requirements.replace_owned_product_ids and not requirements.configuration_id:
        raise HTTPException(
            422, "Choose the saved room or PC that holds the items to replace"
        )
    for slot in requirements.slots:
        if category_spec(slot.category).domain != domain:
            raise HTTPException(
                422, "Every item must belong to the chosen kind of setup"
            )
        if slot.owned_product_id:
            item = find_private(db, OwnedProduct, owner, slot.owned_product_id)
            if (
                item.category != slot.category
                or slot.listing_id
                or (slot.product_id and item.product_id != slot.product_id)
            ):
                raise HTTPException(
                    422, "The owned item does not match this requirement"
                )
        if (
            slot.product_id
            and canonical(db, slot.product_id)["category"] != slot.category
        ):
            raise HTTPException(
                422, "The locked product does not match this requirement"
            )


def assign_requirements(db, owner, data):
    requirements = data.requirements
    if not requirements.slots and not requirements.configuration_id:
        requirements = requirements.model_copy(
            update={"slots": infer_slots(data.domain, data.intent)}
        )
    verify_requirements(db, owner, data.domain, requirements)
    return requirements.model_dump(mode="json")


def create(db, owner, data: MissionInput):
    mission = Mission(
        owner_id=owner,
        title=data.title,
        domain=data.domain,
        intent=data.intent,
        budget=data.budget,
        deadline=data.deadline,
        requirements=assign_requirements(db, owner, data),
    )
    db.add(mission)
    db.flush()
    event(
        db,
        mission,
        "MissionCreated",
        {
            "revision": mission.revision,
            "title": mission.title,
            "intent": mission.intent,
            "requirements": mission.requirements,
            "budget": mission.budget,
            "deadline": mission.deadline,
        },
    )
    return mission


def revise(db, mission, data: MissionInput):
    ensure_editable(mission)
    if data.domain != mission.domain:
        raise HTTPException(422, "Start another setup for a different kind of project")
    mission.requirements = assign_requirements(db, mission.owner_id, data)
    mission.title, mission.intent, mission.budget, mission.deadline = (
        data.title,
        data.intent,
        data.budget,
        data.deadline,
    )
    mission.revision += 1
    mission.approved_version = None
    move(db, mission, "DRAFT")
    event(
        db,
        mission,
        "RequirementsUpdated",
        {
            "revision": mission.revision,
            "title": mission.title,
            "intent": mission.intent,
            "requirements": mission.requirements,
            "budget": mission.budget,
            "deadline": mission.deadline,
        },
    )


def lock_product(db, mission, data):
    ensure_editable(mission)
    requirements = Requirements(**mission.requirements)
    if data.slot > len(requirements.slots):
        raise HTTPException(404, "That item is not in this setup")
    requirements.slots[data.slot - 1] = requirements.slots[data.slot - 1].model_copy(
        update=data.model_dump(exclude={"slot"})
    )
    verify_requirements(db, mission.owner_id, mission.domain, requirements)
    mission.requirements = requirements.model_dump(mode="json")
    mission.revision += 1
    mission.approved_version = None
    move(db, mission, "DRAFT")
    event(
        db,
        mission,
        "ProductLocked",
        {"revision": mission.revision, **data.model_dump()},
    )


def missing_inputs(db, mission):
    req = Requirements(**mission.requirements)
    missing = []
    saved = None
    if not req.slots and not req.configuration_id:
        missing.append("Add at least one item, or start from a saved room or PC.")
    if req.configuration_id:
        saved = find_private(db, Configuration, mission.owner_id, req.configuration_id)
    if mission.domain == "home":
        dimensions = (
            req.room.model_dump() if req.room else saved.requirements if saved else {}
        )
        if not all(
            dimensions.get(axis) for axis in ("width_cm", "depth_cm", "height_cm")
        ):
            missing.append("Enter the room width, depth and height in centimetres.")
        if any(slot.placement.x_cm is None for slot in req.slots):
            missing.append("Place every piece of furniture on the floor plan.")
    if mission.deadline <= today():
        missing.append("Choose a delivery date after today.")
    return missing


def optimizer_input(mission, requirements=None):
    data = requirements or Requirements(**mission.requirements)
    days = (mission.deadline - today()).days
    if days < 1:
        raise HTTPException(409, "The delivery date has passed. Choose a later one")
    return OptimizationInput(
        domain=mission.domain,
        budget=mission.budget,
        max_delivery_days=min(60, days),
        **data.model_dump(mode="json"),
    )


def plan(db, mission, reason):
    ensure_editable(mission)
    missing = missing_inputs(db, mission)
    if missing:
        raise HTTPException(422, " ".join(missing))
    move(db, mission, "PLANNING")
    mission.approved_version = None
    result = optimize(db, mission.owner_id, optimizer_input(mission))
    number = (
        db.scalar(
            select(func.max(BundleVersion.number)).where(
                BundleVersion.mission_id == mission.id
            )
        )
        or 0
    )
    generation = uuid4()
    metadata = {key: value for key, value in result.items() if key != "bundles"}
    for rank, bundle in enumerate(result["bundles"] or [None], 1):
        version = BundleVersion(
            mission_id=mission.id,
            number=number + rank,
            revision=mission.revision,
            generation=generation,
            reason=reason,
            solver_status=result["solver_status"],
            snapshot=jsonable_encoder(
                {
                    "bundle": bundle,
                    "result": metadata,
                    "requirements": mission.requirements,
                    "budget": mission.budget,
                    "deadline": mission.deadline,
                }
            ),
        )
        db.add(version)
        event(
            db,
            mission,
            "BundleGenerated",
            {
                "version": version.number,
                "generation": generation,
                "rank": rank,
                "solver_status": result["solver_status"],
                "feasible": bundle is not None,
                "reason": reason,
            },
        )
    move(db, mission, "AWAITING_APPROVAL" if result["bundles"] else "DRAFT")
    db.flush()


def version_for(db, mission, number):
    return db.scalar(
        select(BundleVersion).where(
            BundleVersion.mission_id == mission.id, BundleVersion.number == number
        )
    )


def compatible_version(db, mission, version):
    snapshot = version.snapshot["bundle"]
    req = Requirements(**mission.requirements)
    for item in snapshot["selections"]:
        slot = req.slots[item["slot"] - 1]
        req.slots[item["slot"] - 1] = Slot.model_validate(
            {
                **slot.model_dump(),
                "listing_id": item["listing_id"],
                "product_id": item["product_id"],
                "owned_product_id": item["owned_product_id"],
            }
        )
    current = optimize(db, mission.owner_id, optimizer_input(mission, req))["bundles"]

    def identity(bundle):
        return (
            sorted(
                (
                    str(line["listing_id"]),
                    line["quantity"],
                    line["unit_price"],
                    line["delivery_days"],
                )
                for line in bundle["lines"]
            ),
            sorted(str(item["id"]) for item in bundle["reused_products"]),
        )

    if not current or not any(
        identity(bundle) == identity(snapshot) for bundle in current
    ):
        raise HTTPException(
            409,
            "A price, stock level or detail changed since this plan was made. Make a new plan and approve it.",
        )
    return snapshot


def approve(db, mission, number):
    if mission.state != "AWAITING_APPROVAL":
        raise HTTPException(409, "Make a plan before you approve one")
    version = version_for(db, mission, number)
    latest = db.scalar(
        select(BundleVersion.generation)
        .where(BundleVersion.mission_id == mission.id)
        .order_by(BundleVersion.number.desc())
        .limit(1)
    )
    if (
        not version
        or version.revision != mission.revision
        or version.generation != latest
        or not version.snapshot["bundle"]
    ):
        raise HTTPException(409, "Choose one of the options from the latest plan")
    snapshot = compatible_version(db, mission, version)
    mission.approved_version = number
    move(db, mission, "APPROVED")
    event(db, mission, "BundleApproved", {"version": number, "cost": snapshot["cost"]})
    for item in snapshot["selections"]:
        if item["owned_product_id"]:
            event(
                db,
                mission,
                "RequirementFulfilled",
                {"slot": item["slot"], "owned_product_id": item["owned_product_id"]},
                dedupe=f"slot:{number}:{item['slot']}",
            )
    if not snapshot["lines"]:
        move(db, mission, "FULFILLED")
        event(db, mission, "MissionCompleted", {"version": number}, dedupe="completed")


def linked_orders(db, mission):
    return list(
        db.scalars(
            select(Order)
            .join(Purchase, Purchase.checkout_id == Order.checkout_id)
            .where(
                Purchase.mission_id == mission.id, Order.buyer_id == mission.owner_id
            )
            .order_by(Order.created_at, Order.id)
        )
    )


def financials(db, mission, orders=None):
    orders = linked_orders(db, mission) if orders is None else orders
    amounts = Counter()
    for payment in db.scalars(
        select(Payment).where(Payment.order_id.in_([o.id for o in orders]))
    ):
        amounts[payment.status] += payment.amount
    version = (
        version_for(db, mission, mission.approved_version)
        if mission.approved_version
        else db.scalar(
            select(BundleVersion)
            .where(
                BundleVersion.mission_id == mission.id,
                BundleVersion.revision == mission.revision,
            )
            .order_by(BundleVersion.number.desc())
            .limit(1)
        )
    )
    bundle = version.snapshot["bundle"] if version else None
    estimated = Decimal(bundle["cost"]) if bundle else Decimal(0)
    available = mission.budget - amounts["succeeded"] - amounts["pending"]
    money = {
        "authorized": mission.budget,
        "estimated": estimated,
        "reserved": amounts["pending"],
        "confirmed": amounts["succeeded"],
        "remaining": available,
        "refunds": amounts["reversed"],
    }
    return {
        **{key: format(value, ".2f") for key, value in money.items()},
        "potential_violation": estimated > mission.budget or available < 0,
    }


def purchase(db, mission, data, *, sourced=False):
    from nexora.sourcing import service as sourcing

    if not sourced and sourcing.requires_orchestration(db, mission, data.version):
        raise HTTPException(
            409, "You accepted a seller quote. Order it from the Ask sellers page"
        )
    scope = f"{mission.id}:{data.version}"
    checkout_input = CheckoutInput(
        address_id=data.address_id,
        idempotency_key=data.idempotency_key,
        simulation=data.simulation,
        quote=commerce.fingerprint(scope),
    )
    previous = db.scalar(
        select(Purchase).where(
            Purchase.mission_id == mission.id,
            Purchase.idempotency_key == data.idempotency_key,
        )
    )
    if previous:
        checkout = db.get(Checkout, previous.checkout_id)
        if (
            previous.bundle_version != data.version
            or checkout.request_hash
            != commerce.checkout_request_hash(checkout_input, scope)
        ):
            raise HTTPException(
                409, "This order request belongs to a different approval"
            )
        return commerce.checkout_result(db, checkout)
    if mission.state != "APPROVED" or mission.approved_version != data.version:
        raise HTTPException(409, "Approve this plan before you order")
    version = version_for(db, mission, data.version)
    bundle = compatible_version(db, mission, version)
    move(db, mission, "PURCHASING")
    event(
        db,
        mission,
        "BudgetReserved",
        {"amount": bundle["cost"], "version": data.version},
    )
    checkout = commerce.checkout_allocations(
        db,
        mission.owner_id,
        checkout_input,
        approved_lines=bundle["lines"],
        approval_scope=scope,
        spend_limit=Decimal(financials(db, mission)["remaining"]),
        max_days=optimizer_input(mission).max_delivery_days,
    )
    db.add(
        Purchase(
            mission_id=mission.id,
            checkout_id=checkout["id"],
            bundle_version=data.version,
            idempotency_key=data.idempotency_key,
        )
    )
    db.flush()
    if checkout["status"] == "declined":
        event(
            db,
            mission,
            "BudgetReleased",
            {"amount": bundle["cost"], "checkout": checkout["id"]},
        )
        move(db, mission, "FAILED")
        event(db, mission, "PurchaseFailed", {"checkout": checkout["id"]})
    else:
        event(
            db,
            mission,
            "BudgetConfirmed",
            {"amount": bundle["cost"], "checkout": checkout["id"]},
        )
        for key in checkout["order_ids"]:
            event(
                db,
                mission,
                "OrderPlaced",
                {"order_id": key, "version": data.version},
                dedupe=f"placed:{key}",
            )
        reconcile(db, mission)
    return checkout


def requirement_progress(db, mission, orders):
    version = (
        version_for(db, mission, mission.approved_version)
        if mission.approved_version
        else None
    )
    if not version:
        return [
            {"slot": index, "category": slot.category, "status": "pending"}
            for index, slot in enumerate(Requirements(**mission.requirements).slots, 1)
        ]
    states = {order.id: order.status for order in orders}
    by_listing = Counter()
    for item in db.scalars(select(OrderItem).where(OrderItem.order_id.in_(states))):
        by_listing[str(item.listing_id), states[item.order_id]] += item.quantity
    progress = []
    for item in version.snapshot["bundle"]["selections"]:
        slot = {**item, "status": "owned" if item["owned_product_id"] else "pending"}
        listing = item["listing_id"]
        for order_state in ("fulfilled", "shipped", "confirmed", "cancelled"):
            if listing and by_listing[listing, order_state] > 0:
                by_listing[listing, order_state] -= 1
                slot["status"] = {
                    "fulfilled": "fulfilled",
                    "shipped": "shipped",
                    "confirmed": "ordered",
                    "cancelled": "cancelled",
                }[order_state]
                break
        progress.append(slot)
    return progress


def reconcile(db, mission, orders=None):
    orders = linked_orders(db, mission) if orders is None else orders
    if mission.state not in {"PURCHASING", "PARTIALLY_FULFILLED", "AT_RISK"}:
        return
    progress = requirement_progress(db, mission, orders)
    satisfied = [item for item in progress if item["status"] in {"owned", "fulfilled"}]
    for item in satisfied:
        event(
            db,
            mission,
            "RequirementFulfilled",
            {"slot": item["slot"], "listing_id": item["listing_id"]},
            dedupe=f"slot:{mission.approved_version}:{item['slot']}",
        )
    delayed = today() > mission.deadline and any(
        item["status"] not in {"owned", "fulfilled"} for item in progress
    )
    if delayed:
        for order in orders:
            if order.status in {"confirmed", "shipped"}:
                event(
                    db,
                    mission,
                    "ShipmentDelayed",
                    {"order_id": order.id, "deadline": mission.deadline},
                    dedupe=f"delay:{order.id}",
                )
    if progress and len(satisfied) == len(progress):
        move(db, mission, "FULFILLED")
        event(
            db,
            mission,
            "MissionCompleted",
            {"version": mission.approved_version},
            dedupe="completed",
        )
    elif delayed or any(item["status"] == "cancelled" for item in progress):
        move(db, mission, "AT_RISK")
        event(
            db,
            mission,
            "MissionAtRisk",
            {"reason": "delivery deadline" if delayed else "cancelled order"},
            dedupe=f"risk:{'deadline' if delayed else 'cancelled'}",
        )
    elif satisfied:
        move(db, mission, "PARTIALLY_FULFILLED")
    elif (
        mission.state == "AT_RISK"
        and progress
        and all(item["status"] in {"ordered", "shipped"} for item in progress)
    ):
        move(db, mission, "PURCHASING")


def observe_order(db, order):
    mission = db.scalar(
        select(Mission)
        .join(Purchase, Purchase.mission_id == Mission.id)
        .where(
            Purchase.checkout_id == order.checkout_id,
            Mission.owner_id == order.buyer_id,
        )
        .with_for_update(of=Mission)
    )
    if not mission:
        return
    kind = {
        "cancelled": "OrderCancelled",
        "shipped": "OrderShipped",
        "fulfilled": "OrderDelivered",
    }.get(order.status)
    if kind:
        details = {"order_id": order.id}
        if kind == "OrderCancelled":
            amounts = db.scalars(
                select(Payment.amount).where(
                    Payment.order_id == order.id, Payment.status == "reversed"
                )
            )
            details["refund"] = format(sum(amounts, Decimal(0)), ".2f")
        event(db, mission, kind, details, dedupe=f"{kind}:{order.id}")
    reconcile(db, mission)
    from nexora.sourcing import service as sourcing

    sourcing.reconcile(db, mission)


def cancel(db, mission):
    if any(order.status != "cancelled" for order in linked_orders(db, mission)):
        raise HTTPException(409, "Cancel the open orders before you close this setup")
    move(db, mission, "CANCELLED")
    event(db, mission, "MissionCancelled", dedupe="cancelled")


def header(mission):
    return {
        "id": mission.id,
        "customer_id": mission.owner_id,
        "title": mission.title,
        "domain": mission.domain,
        "state": mission.state,
        "revision": mission.revision,
        "deadline": mission.deadline,
        "intent": mission.intent,
        "budget": format(mission.budget, ".2f"),
        "created_at": mission.created_at,
    }


def details(db, mission):
    orders = linked_orders(db, mission)
    versions = list(
        db.scalars(
            select(BundleVersion)
            .where(BundleVersion.mission_id == mission.id)
            .order_by(BundleVersion.number.desc())
        )
    )
    events = list(
        db.scalars(
            select(MissionEvent)
            .where(MissionEvent.mission_id == mission.id)
            .order_by(MissionEvent.sequence)
        )
    )
    return {
        **header(mission),
        "requirements": mission.requirements,
        "reference": mission.reference,
        "missing_requirements": missing_inputs(db, mission),
        "budget_tracking": financials(db, mission, orders),
        "approved_version": mission.approved_version,
        "progress": requirement_progress(db, mission, orders),
        "orders": commerce.order_views(db, orders),
        "versions": [
            {
                "number": v.number,
                "revision": v.revision,
                "generation": v.generation,
                "created_at": v.created_at,
                "reason": v.reason,
                "solver_status": v.solver_status,
                **v.snapshot,
            }
            for v in versions
        ],
        "events": [
            {
                "id": e.id,
                "sequence": e.sequence,
                "kind": e.kind,
                "created_at": e.created_at,
                "details": e.details,
            }
            for e in events
        ],
    }
