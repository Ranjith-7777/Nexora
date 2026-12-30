import hmac
from typing import Literal
from xml.sax.saxutils import escape

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel
from redis.exceptions import RedisError
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError

from nexora.catalog.models import Category, Product
from nexora.catalog.service import category_views
from nexora.db.session import DatabaseSession
from nexora.identity.models import Role, RoleName
from nexora.identity.service import lookup_user
from nexora.twins.models import TwinJob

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


@router.get("/admin/health")
def service_health(request: Request, db: DatabaseSession, response: Response):
    """Detailed state for operators. Nothing here reaches the storefront."""
    access = request.cookies.get("nexora_access")
    user = lookup_user(db, access) if access else None
    if user is None:
        raise HTTPException(401, "Sign in to continue")
    if user.role_name != RoleName.ADMIN:
        raise HTTPException(403, "Your account does not have access to this operation")
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings
    redis_client = getattr(request.app.state, "redis_client", None)
    redis_state = "not configured"
    if redis_client is not None:
        try:
            redis_client.ping()
            redis_state = "ready"
        except RedisError:
            redis_state = "unavailable"
    extensions = set(db.scalars(text("SELECT extname FROM pg_extension")))
    jobs = db.execute(
        select(
            func.count().filter(TwinJob.status == "pending"),
            func.count().filter(TwinJob.status == "failed"),
        )
    ).one()
    model = request.app.state.encoder.status()
    return {
        "environment": settings.environment,
        "database": {
            "state": "ready",
            "migration": db.scalar(text("SELECT version_num FROM alembic_version")),
            "vector_search": "vector" in extensions,
        },
        "redis": redis_state,
        "twin_queue": {
            "mode": "inline" if settings.inline_twin_worker else "worker",
            "waiting": jobs[0],
            "failed": jobs[1],
        },
        "intelligence": {
            "enabled": settings.intelligence_enabled,
            "model": model.get("identity"),
            "detail": model,
        },
        "payments": "simulated",
        "email": "not configured",
    }


storefront = APIRouter(tags=["storefront"])


@storefront.get("/sitemap.xml", include_in_schema=False)
def sitemap(request: Request, db: DatabaseSession) -> Response:
    """Public pages only. Accounts, carts and orders are never listed."""
    origin = request.app.state.settings.public_origin
    pages = ["/", "/pcs", "/furniture", "/shop", "/discover", "/help"]
    pages += [f"/shop?category={row['slug']}" for row in category_views(db)]
    pages += [
        f"/shop/{slug}"
        for slug in db.scalars(
            select(Product.slug)
            .join(Category)
            .where(Product.status == "approved", ~Category.hidden)
            .order_by(Product.slug)
            .limit(45000)
        )
    ]
    urls = "".join(f"<url><loc>{escape(origin + page)}</loc></url>" for page in pages)
    return Response(
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f"{urls}</urlset>",
        media_type="application/xml",
        headers={"Cache-Control": "public, max-age=3600"},
    )
