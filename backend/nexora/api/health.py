from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy.exc import SQLAlchemyError

from nexora.db.session import DatabaseSession
from nexora.identity.models import Role, RoleName

router = APIRouter(prefix="/api/v1", tags=["operations"])


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: Literal["nexora-api"] = "nexora-api"


@router.get("/health")
def health() -> HealthResponse:
    return HealthResponse()


@router.get("/ready")
def ready(db: DatabaseSession) -> HealthResponse:
    try:
        if db.get(Role, RoleName.CUSTOMER) is None:
            raise HTTPException(503, "Database schema is not ready")
    except SQLAlchemyError:
        raise HTTPException(503, "Database is not ready") from None
    return HealthResponse()
