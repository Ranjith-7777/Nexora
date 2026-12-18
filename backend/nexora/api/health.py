import hmac
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel
from redis.exceptions import RedisError
from sqlalchemy.exc import SQLAlchemyError

from nexora.db.session import DatabaseSession
from nexora.identity.models import Role, RoleName
from nexora.identity.service import lookup_user

router = APIRouter(prefix="/api/v1", tags=["operations"])


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: Literal["nexora-api"] = "nexora-api"


@router.get("/health")
def health() -> HealthResponse:
    return HealthResponse()


@router.get("/ready")
def ready(request: Request, db: DatabaseSession) -> HealthResponse:
    try:
        if db.get(Role, RoleName.CUSTOMER) is None:
            raise HTTPException(503, "Database schema is not ready")
    except SQLAlchemyError:
        raise HTTPException(503, "Database is not ready") from None
    redis_client = getattr(request.app.state, "redis_client", None)
    if redis_client is not None:
        try:
            redis_client.ping()
        except RedisError:
            raise HTTPException(503, "Redis is not ready") from None
    return HealthResponse()


def _authorized_metrics(request: Request, db: DatabaseSession) -> bool:
    configured = request.app.state.settings.metrics_token
    if configured is not None:
        expected = configured.get_secret_value()
        auth_header = request.headers.get("authorization", "")
        bearer = (
            auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
        )
        token = request.headers.get("x-metrics-token", "") or bearer
        if token and hmac.compare_digest(token, expected):
            return True
    access_cookie = request.cookies.get("nexora_access")
    if access_cookie:
        user = lookup_user(db, access_cookie)
        if user is not None and user.role_name == RoleName.ADMIN:
            return True
    return False


@router.get("/metrics", response_class=PlainTextResponse)
def metrics(request: Request, db: DatabaseSession) -> PlainTextResponse:
    if not _authorized_metrics(request, db):
        raise HTTPException(403, "Metrics access requires admin session or token")
    body = request.app.state.metrics.render_prometheus(db)
    return PlainTextResponse(
        content=body,
        media_type="text/plain; version=0.0.4; charset=utf-8",
    )
