from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request

from nexora.db.session import DatabaseSession
from nexora.identity.api import Admin, Customer, protect_browser_requests
from nexora.missions.service import mission_for
from nexora.recovery import demo, service
from nexora.recovery.schemas import Application, Approval, DemoDisruption

router = APIRouter(
    prefix="/api/v1/missions", dependencies=[Depends(protect_browser_requests)]
)
demo_router = APIRouter(
    prefix="/api/v1/admin/recovery", dependencies=[Depends(protect_browser_requests)]
)


@demo_router.post("/demo-disruption")
def demo_disruption(
    data: DemoDisruption, request: Request, db: DatabaseSession, admin: Admin
):
    if request.app.state.settings.environment != "development":
        raise HTTPException(404, "Demonstration tools are unavailable")
    from nexora.identity.service import audit

    result = demo.inject(db, data.listing_id, data.scenario)
    audit(db, f"recovery.demo.{data.scenario}", admin.id, data.listing_id)
    return result


@router.get("/{mission_id}/recovery")
def list_proposals(mission_id: UUID, db: DatabaseSession, user: Customer):
    mission = mission_for(db, user.id, mission_id)
    return [service.view(row) for row in service.proposals(db, mission)]


@router.post("/{mission_id}/recovery/{number}/approve")
def approve_proposal(
    mission_id: UUID, number: int, data: Approval, db: DatabaseSession, user: Customer
):
    mission = mission_for(db, user.id, mission_id, write=True)
    row = service.find(db, mission, number)
    service.approve(db, mission, row, data.alternative)
    return service.view(row)


@router.post("/{mission_id}/recovery/{number}/reject")
def reject_proposal(mission_id: UUID, number: int, db: DatabaseSession, user: Customer):
    mission = mission_for(db, user.id, mission_id, write=True)
    row = service.find(db, mission, number)
    service.reject(db, mission, row)
    return service.view(row)


@router.post("/{mission_id}/recovery/{number}/apply")
def apply_proposal(
    mission_id: UUID,
    number: int,
    data: Application,
    db: DatabaseSession,
    user: Customer,
):
    mission = mission_for(db, user.id, mission_id, write=True)
    return service.apply(db, mission, service.find(db, mission, number), data)
