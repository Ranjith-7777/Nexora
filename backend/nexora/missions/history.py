"""Mission history is rebuilt from committed events and immutable plans."""

from datetime import date
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import select

from nexora.missions import service
from nexora.missions.models import MissionEvent
from nexora.missions.schemas import MissionInput

ORDER_STATES = {
    "OrderPlaced": "confirmed",
    "OrderShipped": "shipped",
    "OrderDelivered": "fulfilled",
    "OrderCancelled": "cancelled",
}


def money(value):
    return format(Decimal(str(value)), ".2f")


def events_for(db, mission, through=None):
    statement = select(MissionEvent).where(MissionEvent.mission_id == mission.id)
    if through is not None:
        statement = statement.where(MissionEvent.sequence <= through)
    return list(db.scalars(statement.order_by(MissionEvent.sequence)))


def replay(db, mission, through):
    events = events_for(db, mission, through)
    if not events or (through is not None and events[-1].sequence != through):
        raise HTTPException(404, "Mission event sequence not found")
    state, revision, approval = "DRAFT", 1, None
    requirements = {"slots": []}
    versions, orders, fulfilled = [], {}, {}
    title = intent = deadline = reference = None
    cap = reserved = confirmed = refunds = Decimal(0)
    complete = True
    for item in events:
        data = item.details
        if item.kind in {"MissionCreated", "RequirementsUpdated"}:
            title, intent, deadline = (
                data.get("title", title),
                data["intent"],
                data["deadline"],
            )
            cap, requirements, revision = (
                Decimal(str(data["budget"])),
                data["requirements"],
                data["revision"],
            )
        elif item.kind == "ProductLocked":
            slots = list(requirements["slots"])
            index = data["slot"] - 1
            locks = {
                key: data[key]
                for key in ("product_id", "listing_id", "owned_product_id")
            }
            slots[index] = {**slots[index], **locks}
            requirements = {**requirements, "slots": slots}
            revision = data["revision"]
        elif item.kind == "ReferenceUpdated":
            reference, revision = data["reference"], data["revision"]
        elif item.kind == "StateChanged":
            state = data["to"]
            if state in {"DRAFT", "PLANNING"}:
                approval = None
                fulfilled.clear()
        elif item.kind == "BundleGenerated":
            versions.append(data["version"])
        elif item.kind == "BundleApproved":
            approval = data["version"]
        elif item.kind == "RequirementFulfilled":
            fulfilled[data["slot"]] = {**data, "fulfilled_at": item.created_at}

        if item.kind in ORDER_STATES:
            orders[data["order_id"]] = ORDER_STATES[item.kind]
        if item.kind == "BudgetReserved":
            reserved += Decimal(data["amount"])
        elif item.kind in {"BudgetConfirmed", "BudgetReleased"}:
            amount = Decimal(data["amount"])
            reserved = max(Decimal(0), reserved - amount)
            if item.kind == "BudgetConfirmed":
                confirmed += amount
        elif item.kind == "OrderCancelled":
            if "refund" in data:
                refunded = Decimal(data["refund"])
                refunds += refunded
                confirmed -= refunded
            else:
                complete = False

    last = events[-1]
    approved = service.version_for(db, mission, approval) if approval else None
    bundle = approved.snapshot.get("bundle") if approved else None
    return {
        "sequence": last.sequence,
        "as_of": last.created_at,
        "event_kind": last.kind,
        "state": state,
        "revision": revision,
        "title": title,
        "intent": intent,
        "deadline": deadline,
        "requirements": requirements,
        "reference": reference,
        "visible_versions": versions,
        "approved_version": approval,
        "fulfilled_requirements": list(fulfilled.values()),
        "order_statuses": orders,
        "budget": {
            "authorized": money(cap),
            "estimated": bundle["cost"] if bundle else None,
            "reserved": money(reserved),
            "confirmed": money(confirmed) if complete else None,
            "refunds": money(refunds) if complete else None,
            "remaining": money(cap - confirmed - reserved) if complete else None,
        },
        "budget_evidence_complete": complete,
    }


def require_version(db, mission, number):
    version = service.version_for(db, mission, number)
    if version is None:
        raise HTTPException(404, "Bundle version not found")
    return version


def explanation(version, approvals):
    snapshot = version.snapshot
    bundle, result = snapshot["bundle"], snapshot["result"]
    return {
        "version": version.number,
        "revision": version.revision,
        "reason": version.reason,
        "created_at": version.created_at,
        "solver_status": version.solver_status,
        "feasible": bundle is not None,
        "approvals": approvals,
        "search_scope_complete": result["complete_within_scope"],
        "constraints": {**result["constraints"], "deadline": snapshot["deadline"]},
        "candidate_slots": result["slots"],
        "missing_evidence": result["diagnostics"]["missing_specifications"],
        "known_conflicts": result["diagnostics"]["frequent_conflicts"],
        "possible_relaxations": result.get("possible_relaxations", []),
        "selected": bundle["selections"] if bundle else [],
        "outcome": {
            "cost": bundle["cost"],
            "days": bundle["delivery_days"],
            "vendors": bundle["vendor_count"],
            "reused": len(bundle["reused_products"]),
            **bundle["objective_scores"],
        }
        if bundle
        else None,
        "checks": bundle["compatibility"]["findings"] if bundle else [],
    }


def approval_events(db, mission, numbers):
    result = {number: [] for number in numbers}
    for item in events_for(db, mission):
        number = item.details.get("version")
        if item.kind == "BundleApproved" and number in result:
            result[number].append(item.sequence)
    return result


def explain(db, mission, number):
    version = require_version(db, mission, number)
    return explanation(version, approval_events(db, mission, [number])[number])


def compare(db, mission, previous, current):
    before, after = (
        require_version(db, mission, number) for number in (previous, current)
    )
    older, newer = (row.snapshot["bundle"] for row in (before, after))
    a, b = (
        {
            **row.snapshot["requirements"],
            "budget": row.snapshot["budget"],
            "deadline": row.snapshot["deadline"],
        }
        for row in (before, after)
    )
    fields = [
        {"field": key, "before": a.get(key), "after": b.get(key)}
        for key in sorted(a.keys() | b.keys())
        if a.get(key) != b.get(key)
    ]
    old_slots, new_slots = (
        {slot["slot"]: slot for slot in bundle["selections"]} if bundle else {}
        for bundle in (older, newer)
    )
    slots = [
        {"slot": key, "before": old_slots.get(key), "after": new_slots.get(key)}
        for key in sorted(old_slots.keys() | new_slots.keys())
        if old_slots.get(key) != new_slots.get(key)
    ]
    deltas = None
    if older and newer:
        deltas = {
            "cost": money(Decimal(newer["cost"]) - Decimal(older["cost"])),
            "days": newer["delivery_days"] - older["delivery_days"],
            "vendors": newer["vendor_count"] - older["vendor_count"],
            "reused": len(newer["reused_products"]) - len(older["reused_products"]),
            "preferences": newer["preference_matches"] - older["preference_matches"],
        }
    approvals = approval_events(db, mission, [previous, current])
    return {
        "from": previous,
        "to": current,
        "deltas": deltas,
        "requirements_changed": fields,
        "selections_changed": slots,
        "before": explanation(before, approvals[previous]),
        "after": explanation(after, approvals[current]),
    }


def restore(db, mission, number, replacement_deadline):
    service.ensure_editable(mission)
    version = require_version(db, mission, number)
    snapshot = version.snapshot
    deadline = replacement_deadline or date.fromisoformat(snapshot["deadline"])
    if deadline <= service.today():
        raise HTTPException(
            422, "The earlier deadline has passed. Enter a new delivery date."
        )
    service.revise(
        db,
        mission,
        MissionInput(
            title=mission.title,
            domain=mission.domain,
            intent=mission.intent,
            budget=snapshot["budget"],
            deadline=deadline,
            requirements=snapshot["requirements"],
        ),
    )
    service.event(
        db,
        mission,
        "RequirementsRestored",
        {
            "from_version": number,
            "restored_revision": version.revision,
            "revision": mission.revision,
            "deadline": deadline,
        },
    )
