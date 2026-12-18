"""Transactional queue consumption and owner-scoped history."""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
from json import dumps

from fastapi import HTTPException
from sqlalchemy import delete, func, literal, select
from sqlalchemy.dialects.postgresql import insert

from nexora.missions import service as missions
from nexora.missions.models import Mission
from nexora.twins.models import TwinJob, TwinRevision
from nexora.twins.projection import project

MAX_ATTEMPTS = 5
SELF_EMITTED_KINDS = ("RecoveryProposed", "ContractEvaluated", "SourcingReconciled")


def enqueue_clock(db):
    # A stable per-minute key permits multiple schedulers and restarts.
    bucket = int(datetime.now(UTC).timestamp() // 60)
    statement = (
        insert(TwinJob)
        .from_select(
            ["mission_id", "source_key", "source_kind"],
            select(
                Mission.id, literal(f"clock:{bucket}"), literal("ClockObservation")
            ).where(Mission.state.not_in(["FULFILLED", "CANCELLED"])),
        )
        .on_conflict_do_nothing(index_elements=["mission_id", "source_key"])
    )
    db.execute(statement)


def latest(db, mission_id):
    return db.scalar(
        select(TwinRevision)
        .where(TwinRevision.mission_id == mission_id)
        .order_by(TwinRevision.number.desc())
        .limit(1)
    )


def consume_one(db):
    job = db.scalar(
        select(TwinJob)
        .where(
            TwinJob.status == "pending", TwinJob.available_at <= func.clock_timestamp()
        )
        .order_by(TwinJob.available_at, TwinJob.created_at, TwinJob.id)
        .with_for_update(skip_locked=True)
        .limit(1)
    )
    if job is None:
        return False
    try:
        with db.begin_nested():
            mission = db.scalar(
                select(Mission).where(Mission.id == job.mission_id).with_for_update()
            )
            coalesced = list(
                db.scalars(
                    select(TwinJob)
                    .where(
                        TwinJob.mission_id == job.mission_id,
                        TwinJob.id != job.id,
                        TwinJob.status == "pending",
                        TwinJob.attempts == 0,
                        TwinJob.available_at <= func.clock_timestamp(),
                    )
                    .order_by(TwinJob.created_at, TwinJob.id)
                    .with_for_update(skip_locked=True)
                    .limit(100)
                )
            )
            if mission:
                state_before = mission.state
                # Reconcile time-based domain events before projecting live data.
                missions.reconcile(db, mission)
                snapshot = project(db, mission)
                digest = sha256(
                    dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()
                ).hexdigest()
                previous = latest(db, mission.id)
                number = previous.number if previous else 1
                if not previous or previous.digest != digest:
                    number = previous.number + 1 if previous else 1
                    db.add(
                        TwinRevision(
                            mission_id=mission.id,
                            number=number,
                            source_kind=job.source_kind,
                            source_job_id=job.id,
                            digest=digest,
                            snapshot=snapshot,
                        )
                    )
                db.flush()
                from nexora.recovery.service import generate

                generate(db, mission, number, snapshot)
                from nexora.contracts.service import evaluate_active

                evaluate_active(db, mission, snapshot)
                from nexora.sourcing.service import reconcile

                reconcile(db, mission)
                db.flush()
                if mission.state == state_before:
                    coalesced.extend(
                        db.scalars(
                            select(TwinJob)
                            .where(
                                TwinJob.mission_id == job.mission_id,
                                TwinJob.id != job.id,
                                TwinJob.status == "pending",
                                TwinJob.attempts == 0,
                                TwinJob.source_kind.in_(SELF_EMITTED_KINDS),
                            )
                            .with_for_update(skip_locked=True)
                        )
                    )
        now = datetime.now(UTC)
        for row in (job, *coalesced):
            row.status = "processed"
            row.processed_at = now
            row.error_kind = None
    except Exception as error:
        job.attempts += 1
        job.error_kind = type(error).__name__[:80]
        if job.attempts >= MAX_ATTEMPTS:
            job.status = "failed"
        else:
            job.available_at = datetime.now(UTC) + timedelta(seconds=2**job.attempts)
    return True


def prune_processed(db, *, retention_hours: int = 24, batch_limit: int = 500) -> int:
    cutoff = datetime.now(UTC) - timedelta(hours=retention_hours)
    referenced = select(TwinRevision.id).where(TwinRevision.source_job_id == TwinJob.id)
    victims = (
        select(TwinJob.id)
        .where(
            TwinJob.status == "processed",
            TwinJob.processed_at.is_not(None),
            TwinJob.processed_at < cutoff,
            ~referenced.exists(),
        )
        .order_by(TwinJob.processed_at, TwinJob.id)
        .limit(batch_limit)
    )
    result = db.execute(delete(TwinJob).where(TwinJob.id.in_(victims)))
    return result.rowcount or 0


def revision_view(revision):
    return {
        "number": revision.number,
        "observed_at": revision.created_at,
        "source_kind": revision.source_kind,
        "snapshot": revision.snapshot,
    }


def read(db, mission):
    revision = latest(db, mission.id)
    counts = dict(
        db.execute(
            select(TwinJob.status, func.count())
            .where(TwinJob.mission_id == mission.id)
            .group_by(TwinJob.status)
        ).all()
    )
    revisions = db.execute(
        select(TwinRevision.number, TwinRevision.created_at, TwinRevision.source_kind)
        .where(TwinRevision.mission_id == mission.id)
        .order_by(TwinRevision.number.desc())
        .limit(100)
    ).all()
    return {
        "status": "failed"
        if counts.get("failed")
        else "syncing"
        if counts.get("pending") or not revision
        else "synchronized",
        "pending_events": counts.get("pending", 0),
        "failed_events": counts.get("failed", 0),
        "current": revision_view(revision) if revision else None,
        "history": [
            {"number": number, "observed_at": stamp, "source_kind": kind}
            for number, stamp, kind in revisions
        ],
    }


def read_revision(db, mission, number):
    row = db.scalar(
        select(TwinRevision).where(
            TwinRevision.mission_id == mission.id, TwinRevision.number == number
        )
    )
    if row is None:
        raise HTTPException(404, "Twin revision not found")
    return revision_view(row)


def compare(db, mission, previous, current):
    left, right = (read_revision(db, mission, number) for number in (previous, current))
    before, after = left["snapshot"], right["snapshot"]
    return {
        "before": previous,
        "after": current,
        "changes": [
            {"field": field, "before": before.get(field), "after": after.get(field)}
            for field in sorted(before.keys() | after.keys())
            if before.get(field) != after.get(field)
        ],
    }


def retry_failed(db, job_id):
    row = db.scalar(select(TwinJob).where(TwinJob.id == job_id).with_for_update())
    if not row or row.status != "failed":
        raise HTTPException(404, "Failed twin event not found")
    row.status = "pending"
    row.attempts = 0
    row.error_kind = None
    row.available_at = datetime.now(UTC)
    return {"id": row.id, "status": row.status}
