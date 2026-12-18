from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from nexora.db.session import DatabaseSession
from nexora.identity.api import Admin, Customer, protect_browser_requests
from nexora.identity.service import audit
from nexora.missions.service import mission_for
from nexora.twins import service
from nexora.twins.models import TwinJob

router = APIRouter(
    prefix="/api/v1/missions", dependencies=[Depends(protect_browser_requests)]
)
admin_router = APIRouter(
    prefix="/api/v1/admin/twin-events", dependencies=[Depends(protect_browser_requests)]
)


@admin_router.get("")
def failed_events(db: DatabaseSession, admin: Admin):
    return [
        {
            "id": job.id,
            "mission_id": job.mission_id,
            "source_kind": job.source_kind,
            "attempts": job.attempts,
            "error_kind": job.error_kind,
        }
        for job in db.scalars(
            select(TwinJob)
            .where(TwinJob.status == "failed")
            .order_by(TwinJob.created_at)
            .limit(100)
        )
    ]


@admin_router.get("/metrics")
def queue_metrics(db: DatabaseSession, admin: Admin):
    counts = dict(
        db.execute(select(TwinJob.status, func.count()).group_by(TwinJob.status)).all()
    )
    oldest = db.scalar(
        select(func.min(TwinJob.created_at)).where(TwinJob.status == "pending")
    )
    retries = db.scalar(
        select(func.count())
        .select_from(TwinJob)
        .where(TwinJob.attempts > 0, TwinJob.status == "pending")
    )
    return {
        "pending": counts.get("pending", 0),
        "processed": counts.get("processed", 0),
        "failed": counts.get("failed", 0),
        "retrying": retries,
        "oldest_pending_at": oldest,
    }


@admin_router.post("/{job_id}/retry")
def retry_event(job_id: UUID, db: DatabaseSession, admin: Admin):
    result = service.retry_failed(db, job_id)
    audit(db, "twin.event.retry", admin.id, job_id)
    return result


@router.get("/{mission_id}/twin")
def current_twin(mission_id: UUID, db: DatabaseSession, user: Customer):
    return service.read(db, mission_for(db, user.id, mission_id))


@router.get("/{mission_id}/twin/compare")
def compare_twins(
    mission_id: UUID,
    db: DatabaseSession,
    user: Customer,
    previous: Annotated[int, Query(ge=1)],
    current: Annotated[int, Query(ge=1)],
):
    return service.compare(db, mission_for(db, user.id, mission_id), previous, current)


@router.get("/{mission_id}/twin/revisions/{number}")
def twin_revision(mission_id: UUID, number: int, db: DatabaseSession, user: Customer):
    return service.read_revision(db, mission_for(db, user.id, mission_id), number)
