"""Evaluate typed rules; execute only the explicitly authorized bundle."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid5

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select

from nexora.catalog.models import Product
from nexora.compatibility.evidence import text
from nexora.contracts.models import Contract, Evaluation
from nexora.identity.models import Address
from nexora.missions import service as missions
from nexora.missions.schemas import MissionPurchase
from nexora.recovery.service import fingerprint


def records(db, mission):
    return db.scalars(
        select(Contract)
        .where(Contract.mission_id == mission.id)
        .order_by(Contract.version.desc())
    ).all()


def find(db, mission, number):
    row = db.scalar(
        select(Contract).where(
            Contract.mission_id == mission.id, Contract.version == number
        )
    )
    if row is None:
        raise HTTPException(404, "Shopping contract not found")
    return row


def create(db, mission, data):
    if mission.state in {"CANCELLED", "FULFILLED"}:
        raise HTTPException(
            409, "A completed mission cannot have a new purchase contract"
        )
    if data.spending_limit > mission.budget:
        raise HTTPException(422, "Contract spending limit exceeds the mission budget")
    previous = records(db, mission)
    row = Contract(
        mission_id=mission.id,
        version=previous[0].version + 1 if previous else 1,
        name=data.name,
        rules=[rule.model_dump(mode="json") for rule in data.rules],
        mode=data.mode,
        spending_limit=data.spending_limit,
        expires_at=data.expires_at,
    )
    db.add(row)
    db.flush()
    missions.event(db, mission, "ContractCreated", {"contract_version": row.version})
    return row


def authorize(db, mission, row, data):
    now = datetime.now(UTC)
    if row.state != "draft" or row.expires_at <= now:
        raise HTTPException(409, "Only an unexpired draft contract may be authorized")
    if mission.state != "APPROVED" or mission.approved_version != data.bundle_version:
        raise HTTPException(409, "Authorize the currently approved mission bundle")
    version = missions.version_for(db, mission, data.bundle_version)
    bundle = version.snapshot["bundle"]
    listings = {line["listing_id"] for line in bundle["lines"]}
    slots = {item["slot"] for item in bundle["selections"]}
    for rule in row.rules:
        if (
            rule["kind"] in {"max_price", "dependency_reserved"}
            and rule["listing_id"] not in listings
        ):
            raise HTTPException(
                422, "A contract rule must reference an offer in the approved bundle"
            )
        if rule["kind"] == "preferred_brand" and rule["slot"] not in slots:
            raise HTTPException(
                422, "A brand rule must reference an approved requirement"
            )
    if row.mode == "simulate_purchase":
        from nexora.sourcing.service import requires_orchestration

        if requires_orchestration(db, mission, data.bundle_version):
            raise HTTPException(
                409, "Accepted seller compositions require coordinated checkout"
            )
        address = db.scalar(
            select(Address).where(
                Address.id == data.address_id, Address.user_id == mission.owner_id
            )
        )
        if address is None:
            raise HTTPException(
                422, "Select your delivery address for authorized simulated purchases"
            )
        if not bundle["lines"]:
            raise HTTPException(409, "The bundle does not require a purchase")
    for old in records(db, mission):
        if old.state == "active":
            old.state = "revoked"
            missions.event(
                db,
                mission,
                "ContractRevoked",
                {"contract_version": old.version, "reason": "superseded"},
            )
    row.state, row.authorized_version, row.authorized_at = (
        "active",
        data.bundle_version,
        now,
    )
    row.address_id = data.address_id if row.mode == "simulate_purchase" else None
    missions.event(
        db,
        mission,
        "ContractAuthorized",
        {
            "contract_version": row.version,
            "bundle_version": data.bundle_version,
            "mode": row.mode,
            "limit": row.spending_limit,
            "expires_at": row.expires_at,
        },
    )


def revoke(db, mission, row):
    if row.state not in {"draft", "active"}:
        raise HTTPException(409, "This contract cannot be revoked")
    row.state = "revoked"
    missions.event(db, mission, "ContractRevoked", {"contract_version": row.version})


def inspect(db, mission, row, snapshot):
    instant = datetime.now(UTC)
    results = []

    def check(kind, passed, message, evidence=None):
        results.append(
            {
                "kind": kind,
                "passed": bool(passed),
                "message": message,
                "evidence": evidence,
            }
        )

    selected = {
        item["slot"]: item for item in snapshot["items"] if item["slot"] is not None
    }
    offers = {
        item["listing_id"]: item for item in selected.values() if item.get("listing_id")
    }
    total = Decimal(snapshot["outstanding_observed_cost"])
    deadline = mission.deadline
    days = max(
        (
            item["observation"]["delivery_days"]
            for item in offers.values()
            if item.get("observation")
        ),
        default=0,
    )
    bound = (
        row.authorized_version if row.state == "active" else mission.approved_version
    )
    check(
        "expiry",
        row.expires_at > instant,
        "Contract authorization has not expired.",
        row.expires_at,
    )
    check(
        "approved_version",
        mission.state == "APPROVED"
        and bound == mission.approved_version
        and bound is not None,
        "A current explicitly approved bundle is required.",
        bound,
    )
    check(
        "compatibility",
        bool(
            snapshot["compatibility"]
            and snapshot["compatibility"]["status"] == "compatible"
        ),
        "The currently observed bundle must remain verified compatible.",
    )
    check(
        "budget",
        total <= row.spending_limit
        and total <= Decimal(snapshot["budget"]["remaining"]),
        "The current expenditure must fit the contract and remaining mission limits.",
        str(total),
    )
    check(
        "mission_deadline",
        missions.today() + timedelta(days=days) <= deadline
        and deadline > missions.today(),
        "Current seller estimates must fit the mission deadline.",
    )
    for key, item in offers.items():
        offer = item.get("observation")
        planned = item.get("planned_offer")
        count = sum(
            1 for selection in selected.values() if selection.get("listing_id") == key
        )
        check(
            "offer_current",
            bool(
                offer
                and planned
                and offer["active"]
                and offer["published"]
                and offer["available"] >= count
                and offer["unit_price"] == planned["unit_price"]
                and offer["delivery_days"] == planned["delivery_days"]
            ),
            "Approved offer price, delivery and stock must still match the binding approval.",
            key,
        )
    for payload in row.rules:
        kind = payload["kind"]
        if kind == "max_price":
            item = offers.get(payload["listing_id"], {})
            observed = item.get("observation")
            price = Decimal(observed["unit_price"]) if observed else None
            check(
                kind,
                price is not None and price <= Decimal(payload["maximum"]),
                "Observed unit price must be within the target.",
                str(price) if price is not None else None,
            )
        elif kind == "dependency_reserved":
            quantity = sum(
                entry["quantity"]
                for entry in snapshot["reservations"]
                if entry["listing_id"] == payload["listing_id"]
                and entry["state"] == "active"
            )
            check(
                kind,
                quantity >= payload["quantity"],
                "The required customer-owned reservation must be active.",
                quantity,
            )
        elif kind == "delivery_by":
            from datetime import date

            check(
                kind,
                missions.today() + timedelta(days=days)
                <= date.fromisoformat(payload["date"]),
                "Current delivery estimate must meet the contract date.",
                days,
            )
        elif kind == "spend_cap":
            check(
                kind,
                total <= Decimal(payload["maximum"]),
                "The expenditure must satisfy the additional cap.",
                str(total),
            )
        elif kind == "preferred_brand":
            item = selected.get(payload["slot"], {})
            product = (
                db.get(Product, UUID(item["product_id"]))
                if item.get("product_id")
                else None
            )
            actual = product.manufacturer if product else None
            check(
                kind,
                bool(actual and text(actual) == text(payload["manufacturer"])),
                "Preferred brand must match; otherwise customer review is required.",
                actual,
            )
    if not offers:
        check(
            "purchase_required",
            False,
            "No outstanding approved seller offer is present.",
        )
    return jsonable_encoder(
        {
            "eligible": all(result["passed"] for result in results),
            "rules": results,
            "mode": row.mode,
            "authorized_bundle": bound,
            "estimated_spend": format(total, ".2f"),
        }
    )


def evaluate_active(db, mission, snapshot):
    for row in records(db, mission):
        if row.state != "active":
            continue
        evidence = inspect(db, mission, row, snapshot)
        key = fingerprint(evidence)
        if db.scalar(
            select(Evaluation.id).where(
                Evaluation.contract_id == row.id, Evaluation.fingerprint == key
            )
        ):
            continue
        status = "waiting"
        checkout_id = None
        if row.expires_at <= datetime.now(UTC):
            row.state, status = "expired", "expired"
        elif mission.state in {"FULFILLED", "CANCELLED"}:
            row.state, status = "revoked", "closed"
        elif evidence["eligible"] and row.mode == "notify":
            status = "notification"
        elif evidence["eligible"] and row.mode == "simulate_purchase":
            if row.address_id is None:
                status = "blocked"
            else:
                try:
                    with db.begin_nested():
                        checkout = missions.purchase(
                            db,
                            mission,
                            MissionPurchase(
                                version=row.authorized_version,
                                address_id=row.address_id,
                                idempotency_key=uuid5(row.id, "authorized-purchase"),
                                simulation="success",
                            ),
                        )
                        checkout_id = checkout["id"]
                    status, row.state = "executed", "executed"
                except HTTPException:
                    status = "blocked"
        db.add(
            Evaluation(
                contract_id=row.id,
                fingerprint=key,
                status=status,
                evidence=evidence,
                checkout_id=checkout_id,
            )
        )
        missions.event(
            db,
            mission,
            "ContractEvaluated",
            {
                "contract_version": row.version,
                "status": status,
                "eligible": evidence["eligible"],
            },
            dedupe=f"contract:{row.version}:{key}",
        )


def view(db, row):
    evaluations = db.scalars(
        select(Evaluation)
        .where(Evaluation.contract_id == row.id)
        .order_by(Evaluation.created_at.desc(), Evaluation.id)
    ).all()
    return {
        "version": row.version,
        "name": row.name,
        "rules": row.rules,
        "mode": row.mode,
        "spending_limit": format(row.spending_limit, ".2f"),
        "expires_at": row.expires_at,
        "state": row.state,
        "authorized_version": row.authorized_version,
        "authorized_at": row.authorized_at,
        "evaluations": [
            {
                "id": item.id,
                "created_at": item.created_at,
                "status": item.status,
                "evidence": item.evidence,
                "checkout_id": item.checkout_id,
            }
            for item in evaluations
        ],
    }
