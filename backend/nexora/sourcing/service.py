"""Private buyer requests, seller-owned bids and coordinated checkout."""

from collections import Counter, defaultdict
from datetime import UTC, datetime
from uuid import UUID, uuid4

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import func, select

from nexora.bundles.schemas import Slot
from nexora.bundles.service import matches, optimize
from nexora.catalog.models import SellerListing
from nexora.catalog.service import offer_query, offer_view
from nexora.commerce import service as commerce
from nexora.commerce.models import Order
from nexora.commerce.schemas import OrderAction
from nexora.compatibility.service import canonical
from nexora.identity.models import SellerProfile
from nexora.missions import service as missions
from nexora.missions.models import BundleVersion, Mission
from nexora.missions.schemas import MissionPurchase, Requirements
from nexora.recovery.service import fingerprint
from nexora.sourcing.models import Attempt, Bid, Composition, Request

MAX_ATTEMPTS = 3


def now():
    return datetime.now(UTC)


def publish(db, mission, data):
    missions.ensure_editable(mission)
    requirements = Requirements(**mission.requirements)
    if not requirements.slots or data.expires_at.date() > mission.deadline:
        raise HTTPException(
            422,
            "Select explicit requirement slots and a request expiry within the mission deadline",
        )
    if missions.missing_inputs(db, mission):
        raise HTTPException(
            422, "Complete the mission requirements before publishing a request"
        )
    invitations = data.invitations or requirements.allowed_seller_ids
    if (
        requirements.allowed_seller_ids
        and not invitations <= requirements.allowed_seller_ids
    ):
        raise HTTPException(
            422, "Invitations must satisfy the mission seller restriction"
        )
    sellers = set(
        db.scalars(
            select(SellerProfile.id).where(
                SellerProfile.id.in_(invitations),
                SellerProfile.status == "approved",
            )
        )
    )
    if sellers != invitations:
        raise HTTPException(422, "Invitations must identify approved sellers")
    row = Request(
        mission_id=mission.id,
        revision=mission.revision,
        title=data.title,
        expires_at=data.expires_at,
        invitations=sorted(str(key) for key in invitations),
        requirements=jsonable_encoder(
            {
                "domain": mission.domain,
                "budget": mission.budget,
                "deadline": mission.deadline,
                "slots": [
                    {
                        "slot": i,
                        "category": slot.category,
                        "must_match": slot.must_match,
                        "prefer": slot.prefer,
                        "product_id": slot.product_id,
                    }
                    for i, slot in enumerate(requirements.slots, 1)
                    if not slot.owned_product_id
                ],
            }
        ),
    )
    db.add(row)
    db.flush()
    missions.event(db, mission, "SourcingRequestPublished", {"request_id": row.id})
    return row


def buyer_request(db, owner, request_id, *, write=False):
    row = db.scalar(
        select(Request)
        .join(Mission, Mission.id == Request.mission_id)
        .where(Request.id == request_id, Mission.owner_id == owner)
    )
    if not row:
        raise HTTPException(404, "Shopping request not found")
    mission = missions.mission_for(db, owner, row.mission_id, write=write)
    if write:
        db.refresh(row, with_for_update=True)
    return mission, row


def active(row, mission):
    return (
        row.state == "open"
        and row.expires_at > now()
        and row.revision == mission.revision
        and mission.state in missions.EDITABLE
    )


def seller_request(db, seller, request_id, *, lock=False):
    statement = select(Request).where(Request.id == request_id)
    row = db.scalar(statement.with_for_update() if lock else statement)
    mission = db.get(Mission, row.mission_id) if row else None
    if (
        not row
        or not active(row, mission)
        or row.invitations
        and str(seller.id) not in row.invitations
    ):
        raise HTTPException(404, "Shopping request is not available")
    return mission, row


def request_view(row, *, customer=False):
    data = {
        "id": row.id,
        "title": row.title,
        "state": "expired"
        if row.state == "open" and row.expires_at <= now()
        else row.state,
        "expires_at": row.expires_at,
        "requirements": row.requirements,
    }
    if customer:
        data.update(
            mission_id=row.mission_id,
            invitations=row.invitations,
            revision=row.revision,
        )
    return data


def bid_view(row):
    return {
        "id": row.id,
        "seller_id": row.seller_id,
        "expires_at": row.expires_at,
        "lines": row.lines,
        "state": "expired"
        if row.state == "open" and row.expires_at <= now()
        else row.state,
    }


def submit_bid(db, seller, mission, row, data):
    if data.expires_at > row.expires_at:
        raise HTTPException(422, "Bid expiry must be within the request expiry")
    requirements = Requirements(**mission.requirements)
    quantities = Counter(line.listing_id for line in data.lines)
    offers = {
        item[0].id: offer_view(item)
        for item in db.execute(
            offer_query().where(
                SellerListing.id.in_(quantities), SellerListing.seller_id == seller.id
            )
        )
    }
    lines = []
    for line in data.lines:
        if line.slot > len(requirements.slots) or line.listing_id not in offers:
            raise HTTPException(
                422,
                "Each bid must reference your own listing and a published requirement",
            )
        item = offers[line.listing_id]
        product = canonical(db, item["product_id"])
        slot = requirements.slots[line.slot - 1]
        if (
            not item["active"]
            or not item["published"]
            or item["currency"] != "INR"
            or item["available"] < quantities[line.listing_id]
            or product["category"] != slot.category
            or slot.owned_product_id
            or slot.product_id
            and slot.product_id != product["id"]
            or slot.listing_id
            and slot.listing_id != line.listing_id
            or matches(product["attributes"], slot.must_match) != len(slot.must_match)
            or item["delivery_days"] > (mission.deadline - missions.today()).days
        ):
            raise HTTPException(
                422,
                "Bid offer does not satisfy the published requirement or available quantity",
            )
        lines.append(
            {
                "slot": line.slot,
                "listing_id": line.listing_id,
                "product_id": product["id"],
                "name": product["name"],
                "unit_price": item["unit_price"],
                "delivery_days": item["delivery_days"],
                "seller": item["seller"],
            }
        )
    bid = Bid(
        request_id=row.id,
        seller_id=seller.id,
        expires_at=data.expires_at,
        lines=jsonable_encoder(lines),
    )
    db.add(bid)
    db.flush()
    return bid


def bids(db, row):
    return db.scalars(
        select(Bid).where(Bid.request_id == row.id).order_by(Bid.created_at, Bid.id)
    ).all()


def valid_bids(db, row, ids):
    offers = list(
        db.scalars(
            select(Bid)
            .join(SellerProfile, SellerProfile.id == Bid.seller_id)
            .where(
                Bid.request_id == row.id,
                Bid.id.in_(ids),
                Bid.state.in_(["open", "accepted"]),
                Bid.expires_at > now(),
                SellerProfile.status == "approved",
            )
        )
    )
    if {bid.id for bid in offers} != set(ids):
        raise HTTPException(
            409, "A selected seller bid expired, was withdrawn or became unavailable"
        )
    current = {
        str(item[0].id): offer_view(item)
        for item in db.execute(
            offer_query().where(
                SellerListing.id.in_(
                    {UUID(line["listing_id"]) for bid in offers for line in bid.lines}
                )
            )
        )
    }
    allowed = defaultdict(set)
    for bid in offers:
        for line in bid.lines:
            item = current.get(line["listing_id"])
            if (
                not item
                or not item["active"]
                or not item["published"]
                or item["currency"] != "INR"
                or item["available"] <= 0
                or str(item["seller_id"]) != str(bid.seller_id)
                or item["unit_price"] != line["unit_price"]
                or item["delivery_days"] != line["delivery_days"]
            ):
                raise HTTPException(
                    409,
                    "A selected bid quote changed; ask the seller to submit a fresh offer",
                )
            allowed[line["slot"]].add(UUID(line["listing_id"]))
    return allowed, offers


def compose(db, mission, row, data):
    if not active(row, mission):
        raise HTTPException(
            409, "The request is expired or its mission requirements changed"
        )
    allowed, offers = valid_bids(db, row, data.bid_ids)
    result = optimize(
        db, mission.owner_id, missions.optimizer_input(mission), allowed_by_slot=allowed
    )
    compositions = []
    for bundle in result["bundles"]:
        if not bundle["lines"]:
            continue
        selected = list(bundle["selections"])
        used = {
            bid.id
            for bid in offers
            if any(
                line["slot"] == choice["slot"]
                and line["listing_id"] == str(choice["listing_id"])
                for line in bid.lines
                for choice in selected
            )
        }
        snapshot = jsonable_encoder(
            {
                "bundle": bundle,
                "result": {
                    key: value for key, value in result.items() if key != "bundles"
                },
                "bid_ids": sorted(used),
                "expires_at": min(
                    [
                        row.expires_at,
                        *[bid.expires_at for bid in offers if bid.id in used],
                    ]
                ),
            }
        )
        item = Composition(request_id=row.id, snapshot=snapshot)
        db.add(item)
        compositions.append(item)
    db.flush()
    return {
        "solver_status": result["solver_status"],
        "diagnostics": result["diagnostics"],
        "compositions": [composition_view(db, item) for item in compositions],
    }


def composition_for(db, row, key, *, lock=False):
    statement = select(Composition).where(
        Composition.id == key, Composition.request_id == row.id
    )
    item = db.scalar(statement.with_for_update() if lock else statement)
    if not item:
        raise HTTPException(404, "Composed offer not found")
    return item


def validate_composition(db, mission, row, item):
    if row.revision != mission.revision or row.expires_at <= now():
        raise HTTPException(409, "The sourcing request expired or requirements changed")
    allowed, _ = valid_bids(db, row, {UUID(key) for key in item.snapshot["bid_ids"]})
    bundle = item.snapshot["bundle"]
    requirements = Requirements(**mission.requirements)
    for choice in bundle["selections"]:
        slot = requirements.slots[choice["slot"] - 1]
        requirements.slots[choice["slot"] - 1] = Slot.model_validate(
            {
                **slot.model_dump(),
                "product_id": choice["product_id"],
                "listing_id": choice["listing_id"],
                "owned_product_id": choice["owned_product_id"],
            }
        )
    result = optimize(
        db,
        mission.owner_id,
        missions.optimizer_input(mission, requirements),
        allowed_by_slot=allowed,
    )
    expected = fingerprint([bundle["selections"], bundle["lines"]])
    if not any(
        fingerprint([candidate["selections"], candidate["lines"]]) == expected
        for candidate in result["bundles"]
    ):
        raise HTTPException(
            409,
            "The composed offer no longer meets the mission or checkout constraints",
        )
    return bundle


def accept(db, mission, row, item):
    if not active(row, mission) or item.state != "quoted":
        raise HTTPException(
            409, "Choose an available composed offer from an open request"
        )
    bundle = validate_composition(db, mission, row, item)
    missions.move(db, mission, "PLANNING")
    mission.approved_version = None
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
        reason="Customer accepted composed seller bids",
        solver_status=item.snapshot["result"]["solver_status"],
        snapshot=jsonable_encoder(
            {
                "bundle": bundle,
                "result": item.snapshot["result"],
                "requirements": mission.requirements,
                "budget": mission.budget,
                "deadline": mission.deadline,
            }
        ),
    )
    db.add(version)
    db.flush()
    missions.event(
        db,
        mission,
        "BundleGenerated",
        {"version": number, "generation": version.generation, "reason": version.reason},
    )
    missions.move(db, mission, "AWAITING_APPROVAL")
    missions.approve(db, mission, number)
    row.state, item.state, item.bundle_version = "accepted", "accepted", number
    for bid in bids(db, row):
        if str(bid.id) in item.snapshot["bid_ids"]:
            bid.state = "accepted"
    missions.event(
        db,
        mission,
        "SourcingCompositionAccepted",
        {"composition_id": item.id, "version": number},
    )


def attempt_view(row):
    return {
        "key": row.key,
        "status": row.status,
        "details": row.details,
        "created_at": row.created_at,
    }


def purchase(db, mission, row, item, data):
    digest = fingerprint(data.model_dump(mode="json"))
    previous = db.scalar(
        select(Attempt).where(
            Attempt.composition_id == item.id, Attempt.key == data.key
        )
    )
    if previous:
        if previous.request_hash != digest:
            raise HTTPException(
                409, "Checkout attempt key was reused with different inputs"
            )
        return attempt_view(previous)
    count = db.scalar(
        select(func.count())
        .select_from(Attempt)
        .where(Attempt.composition_id == item.id)
    )
    if (
        item.state not in {"accepted", "failed"}
        or count >= MAX_ATTEMPTS
        or mission.approved_version != item.bundle_version
    ):
        raise HTTPException(409, "The accepted sourcing checkout cannot be retried")
    status = "failed"
    details = {}
    try:
        with db.begin_nested():
            validate_composition(db, mission, row, item)
            if mission.state == "FAILED":
                missions.move(db, mission, "PLANNING")
                missions.move(db, mission, "AWAITING_APPROVAL")
                missions.approve(db, mission, item.bundle_version)
            item.state = "purchasing"
            checkout = missions.purchase(
                db,
                mission,
                MissionPurchase(
                    version=item.bundle_version,
                    address_id=data.address_id,
                    idempotency_key=data.key,
                    simulation=data.simulation,
                ),
                sourced=True,
            )
            details = jsonable_encoder(checkout)
            if checkout["status"] == "succeeded":
                item.checkout_id = checkout["id"]
                status = "confirmed"
    except HTTPException as error:
        details = {"reason": error.detail, "code": error.status_code}
    attempt = Attempt(
        composition_id=item.id,
        key=data.key,
        request_hash=digest,
        status=status,
        details=details,
    )
    db.add(attempt)
    item.state = status
    db.flush()
    missions.event(
        db,
        mission,
        "SourcingCheckoutAttempted",
        {"composition_id": item.id, "attempt": count + 1, "status": status},
    )
    return attempt_view(attempt)


def reconcile(db, mission):
    compositions = db.scalars(
        select(Composition)
        .join(Request)
        .where(Request.mission_id == mission.id, Composition.checkout_id.is_not(None))
    ).all()
    for item in compositions:
        orders = list(
            db.scalars(select(Order).where(Order.checkout_id == item.checkout_id))
        )
        states = {order.status for order in orders}
        if states == {"fulfilled"}:
            status = "fulfilled"
        elif states == {"cancelled"}:
            status = "compensated"
        elif "cancelled" in states:
            status = "at_risk"
        elif "fulfilled" in states:
            status = "partial"
        else:
            status = "confirmed"
        if item.state != status:
            item.state = status
            missions.event(
                db,
                mission,
                "SourcingReconciled",
                {"composition_id": item.id, "state": status},
            )


def compensate(db, mission, item):
    if not item.checkout_id:
        raise HTTPException(409, "No committed seller orders are linked")
    orders = list(
        db.scalars(
            select(Order)
            .where(
                Order.checkout_id == item.checkout_id,
                Order.buyer_id == mission.owner_id,
            )
            .order_by(Order.id)
            .with_for_update()
        )
    )
    for order in orders:
        if order.status == "confirmed":
            commerce.transition(
                db, order, OrderAction(action="cancel"), mission.owner_id
            )
    reconcile(db, mission)
    return composition_view(db, item)


def composition_view(db, item):
    attempts = db.scalars(
        select(Attempt)
        .where(Attempt.composition_id == item.id)
        .order_by(Attempt.created_at, Attempt.id)
    ).all()
    orders = (
        list(db.scalars(select(Order).where(Order.checkout_id == item.checkout_id)))
        if item.checkout_id
        else []
    )
    return {
        "id": item.id,
        "state": item.state,
        "bundle_version": item.bundle_version,
        "checkout_id": item.checkout_id,
        **item.snapshot,
        "attempts": [attempt_view(row) for row in attempts],
        "orders": commerce.order_views(db, orders),
    }


def requires_orchestration(db, mission, version):
    return (
        db.scalar(
            select(Composition.id)
            .join(Request)
            .where(
                Request.mission_id == mission.id, Composition.bundle_version == version
            )
        )
        is not None
    )
