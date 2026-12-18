from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from sqlalchemy import select

from nexora.db.session import DatabaseSession
from nexora.identity.api import Customer, protect_browser_requests
from nexora.intelligence.api import uploaded_image
from nexora.intelligence.images import dominant_colour, pixel_hash
from nexora.intelligence.model import IntelligenceUnavailable
from nexora.missions import history, service
from nexora.missions.models import Mission
from nexora.missions.schemas import (
    Approval,
    LockInput,
    MissionInput,
    MissionPurchase,
    PlanInput,
    RestoreVersion,
)

router = APIRouter(
    prefix="/api/v1/missions", dependencies=[Depends(protect_browser_requests)]
)


@router.get("")
def list_missions(db: DatabaseSession, user: Customer):
    return [
        service.header(row)
        for row in db.scalars(
            select(Mission)
            .where(Mission.owner_id == user.id)
            .order_by(Mission.created_at.desc(), Mission.id)
        )
    ]


@router.post("", status_code=201)
def create_mission(data: MissionInput, db: DatabaseSession, user: Customer):
    return service.details(db, service.create(db, user.id, data))


@router.get("/{mission_id}")
def get_mission(mission_id: UUID, db: DatabaseSession, user: Customer):
    return service.details(db, service.mission_for(db, user.id, mission_id))


@router.put("/{mission_id}/requirements")
def update_requirements(
    mission_id: UUID, data: MissionInput, db: DatabaseSession, user: Customer
):
    row = service.mission_for(db, user.id, mission_id, write=True)
    service.revise(db, row, data)
    return service.details(db, row)


@router.put("/{mission_id}/lock")
def product_lock(
    mission_id: UUID, data: LockInput, db: DatabaseSession, user: Customer
):
    row = service.mission_for(db, user.id, mission_id, write=True)
    service.lock_product(db, row, data)
    return service.details(db, row)


@router.put("/{mission_id}/reference")
def reference(
    mission_id: UUID,
    request: Request,
    db: DatabaseSession,
    user: Customer,
    image: Annotated[UploadFile, File()],
):
    row = service.mission_for(db, user.id, mission_id, write=True)
    service.ensure_editable(row)
    picture = uploaded_image(request, image)
    detections = []
    if request.app.state.settings.intelligence_enabled:
        try:
            detections = request.app.state.detector.detect(picture)
        except IntelligenceUnavailable:
            pass
    row.reference = {
        "hash": pixel_hash(picture),
        "colour": dominant_colour(picture),
        "width": picture.width,
        "height": picture.height,
        "detections": detections,
    }
    row.revision += 1
    row.approved_version = None
    service.move(db, row, "DRAFT")
    service.event(
        db,
        row,
        "ReferenceUpdated",
        {"revision": row.revision, "reference": row.reference},
    )
    return service.details(db, row)


@router.post("/{mission_id}/plan")
def generate_plan(
    mission_id: UUID,
    data: PlanInput,
    request: Request,
    db: DatabaseSession,
    user: Customer,
):
    request.app.state.optimize_throttle.acquire(str(user.id))
    row = service.mission_for(db, user.id, mission_id, write=True)
    service.plan(db, row, data.reason)
    return service.details(db, row)


@router.post("/{mission_id}/approve")
def approve_plan(mission_id: UUID, data: Approval, db: DatabaseSession, user: Customer):
    row = service.mission_for(db, user.id, mission_id, write=True)
    service.approve(db, row, data.version)
    return service.details(db, row)


@router.post("/{mission_id}/purchase")
def buy_approved_plan(
    mission_id: UUID, data: MissionPurchase, db: DatabaseSession, user: Customer
):
    row = service.mission_for(db, user.id, mission_id, write=True)
    checkout = service.purchase(db, row, data)
    return {"checkout": checkout, "mission": service.details(db, row)}


@router.post("/{mission_id}/refresh")
def refresh_mission(mission_id: UUID, db: DatabaseSession, user: Customer):
    row = service.mission_for(db, user.id, mission_id, write=True)
    service.reconcile(db, row)
    return service.details(db, row)


@router.post("/{mission_id}/cancel")
def cancel_mission(mission_id: UUID, db: DatabaseSession, user: Customer):
    row = service.mission_for(db, user.id, mission_id, write=True)
    service.cancel(db, row)
    return service.details(db, row)


@router.get("/{mission_id}/history")
def replay_mission(
    mission_id: UUID,
    db: DatabaseSession,
    user: Customer,
    through: Annotated[int | None, Query(ge=1)] = None,
):
    return history.replay(db, service.mission_for(db, user.id, mission_id), through)


@router.get("/{mission_id}/history/compare")
def compare_bundles(
    mission_id: UUID,
    db: DatabaseSession,
    user: Customer,
    previous: Annotated[int, Query(ge=1)],
    current: Annotated[int, Query(ge=1)],
):
    return history.compare(
        db, service.mission_for(db, user.id, mission_id), previous, current
    )


@router.get("/{mission_id}/history/versions/{version}")
def explain_bundle(mission_id: UUID, version: int, db: DatabaseSession, user: Customer):
    return history.explain(db, service.mission_for(db, user.id, mission_id), version)


@router.post("/{mission_id}/history/restore")
def restore_version(
    mission_id: UUID, data: RestoreVersion, db: DatabaseSession, user: Customer
):
    row = service.mission_for(db, user.id, mission_id, write=True)
    history.restore(db, row, data.version, data.deadline)
    return service.details(db, row)
