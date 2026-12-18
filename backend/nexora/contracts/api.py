from uuid import UUID

from fastapi import APIRouter, Depends

from nexora.contracts import service
from nexora.contracts.schemas import Authorization, ContractInput
from nexora.db.session import DatabaseSession
from nexora.identity.api import Customer, protect_browser_requests
from nexora.missions.service import mission_for
from nexora.twins.projection import project

router = APIRouter(
    prefix="/api/v1/missions", dependencies=[Depends(protect_browser_requests)]
)


@router.get("/{mission_id}/contracts")
def list_contracts(mission_id: UUID, db: DatabaseSession, user: Customer):
    mission = mission_for(db, user.id, mission_id)
    return [service.view(db, row) for row in service.records(db, mission)]


@router.post("/{mission_id}/contracts", status_code=201)
def create_contract(
    mission_id: UUID, data: ContractInput, db: DatabaseSession, user: Customer
):
    mission = mission_for(db, user.id, mission_id, write=True)
    return service.view(db, service.create(db, mission, data))


@router.post("/{mission_id}/contracts/{version}/authorize")
def authorize_contract(
    mission_id: UUID,
    version: int,
    data: Authorization,
    db: DatabaseSession,
    user: Customer,
):
    mission = mission_for(db, user.id, mission_id, write=True)
    row = service.find(db, mission, version)
    service.authorize(db, mission, row, data)
    return service.view(db, row)


@router.post("/{mission_id}/contracts/{version}/revoke")
def revoke_contract(
    mission_id: UUID, version: int, db: DatabaseSession, user: Customer
):
    mission = mission_for(db, user.id, mission_id, write=True)
    row = service.find(db, mission, version)
    service.revoke(db, mission, row)
    return service.view(db, row)


@router.get("/{mission_id}/contracts/{version}/dry-run")
def dry_run(mission_id: UUID, version: int, db: DatabaseSession, user: Customer):
    mission = mission_for(db, user.id, mission_id)
    return service.inspect(
        db, mission, service.find(db, mission, version), project(db, mission)
    )
