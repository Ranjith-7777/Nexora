import logging
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from time import perf_counter
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from sqlalchemy.orm import sessionmaker

from nexora.api.errors import register_error_handlers
from nexora.api.health import router, storefront
from nexora.bundles.api import router as bundles_router
from nexora.catalog.api import router as catalog_router
from nexora.commerce.api import router as commerce_router
from nexora.compatibility.api import router as compatibility_router
from nexora.contracts.api import router as contract_router
from nexora.core.config import Settings
from nexora.core.logging import configure_logging, request_id_var
from nexora.core.metrics import MetricsRegistry
from nexora.db.session import database_engine
from nexora.engagement.api import router as engagement_router
from nexora.identity.api import router as identity_router
from nexora.identity.throttle import (
    DistributedThrottle,
    LoginThrottle,
    build_redis_client,
)
from nexora.intelligence.api import router as intelligence_router
from nexora.intelligence.model import OpenClipEncoder
from nexora.intelligence.scene import SceneDetector
from nexora.missions.api import router as mission_router
from nexora.recovery.api import demo_router
from nexora.recovery.api import router as recovery_router
from nexora.sourcing.api import router as sourcing_router
from nexora.support.api import router as support_router
from nexora.twins.api import admin_router as twin_admin_router
from nexora.twins.api import router as twin_router
from nexora.twins.inline import InlineTwinWorker

logger = logging.getLogger(__name__)


class _BodyTooLarge(Exception):
    pass


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    url = settings.db_url
    engine = database_engine(url) if url is not None else None
    redis_client = build_redis_client(
        settings.redis_url.get_secret_value() if settings.redis_url else None
    )
    encoder = OpenClipEncoder(settings)
    factory = sessionmaker(engine, expire_on_commit=False) if engine else None

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        configure_logging(settings.log_level)
        logger.info("Starting Nexora API in %s", settings.environment)
        encoder.prewarm()
        try:
            yield
        finally:
            if redis_client is not None:
                redis_client.close()
            if engine is not None:
                engine.dispose()

    app = FastAPI(title="Nexora API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.session_factory = factory
    app.state.redis_client = redis_client
    app.state.encoder = encoder
    app.state.detector = SceneDetector(settings)
    app.state.login_throttle = LoginThrottle(redis_client=redis_client)
    app.state.register_throttle = DistributedThrottle(
        "register",
        attempts=20,
        window_seconds=60,
        redis_client=redis_client,
        message="Too many registration attempts; retry shortly",
    )
    app.state.refresh_throttle = DistributedThrottle(
        "refresh",
        attempts=30,
        window_seconds=60,
        redis_client=redis_client,
        message="Too many session refresh attempts; retry shortly",
    )
    app.state.recovery_throttle = DistributedThrottle(
        "recovery",
        attempts=10,
        window_seconds=300,
        redis_client=redis_client,
        message="Too many password attempts; retry in a few minutes",
    )
    app.state.support_throttle = DistributedThrottle(
        "support",
        attempts=10,
        window_seconds=60,
        redis_client=redis_client,
        message="Too many messages; retry shortly",
    )
    app.state.intelligence_throttle = DistributedThrottle(
        "intelligence",
        attempts=30,
        window_seconds=60,
        redis_client=redis_client,
        message="Too many intelligence requests; retry shortly",
    )
    app.state.optimize_throttle = DistributedThrottle(
        "optimize",
        attempts=30,
        window_seconds=60,
        redis_client=redis_client,
        message="Too many optimization requests; retry shortly",
    )
    app.state.metrics = MetricsRegistry()
    inline_twins = (
        InlineTwinWorker(factory) if settings.inline_twin_worker and factory else None
    )
    request_id_pattern = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

    @app.middleware("http")
    async def bound_requests(request: Request, call_next):
        incoming_id = request.headers.get("x-request-id", "").strip()
        request_id = (
            incoming_id if request_id_pattern.match(incoming_id) else str(uuid4())
        )
        token = request_id_var.set(request_id)
        started = perf_counter()
        response = None
        content_type = request.headers.get("content-type", "").lower()
        multipart = content_type.startswith("multipart/form-data")
        limit = (
            settings.image_byte_limit + 65_536
            if multipart
            else settings.json_byte_limit
        )
        length = request.headers.get("content-length")
        if length is not None:
            if not length.isdigit():
                response = JSONResponse(
                    {
                        "error": {
                            "code": "http_400",
                            "message": "Invalid Content-Length header",
                        }
                    },
                    status_code=400,
                )
            elif int(length) > limit:
                response = JSONResponse(
                    {
                        "error": {
                            "code": "http_413",
                            "message": "Request exceeds the size limit",
                        }
                    },
                    status_code=413,
                )
        if response is None:
            received = 0
            too_large = False
            original_receive = request._receive

            async def bounded_receive():
                nonlocal received, too_large
                message = await original_receive()
                if message.get("type") == "http.request":
                    received += len(message.get("body", b""))
                    if received > limit:
                        too_large = True
                        raise _BodyTooLarge()
                return message

            request._receive = bounded_receive
            try:
                if inline_twins and inline_twins.before(request):
                    await run_in_threadpool(inline_twins.drain)
                response = await call_next(request)
                if inline_twins and inline_twins.after(request, response.status_code):
                    await run_in_threadpool(inline_twins.drain)
            except Exception as error:
                if too_large or isinstance(error, _BodyTooLarge):
                    response = JSONResponse(
                        {
                            "error": {
                                "code": "http_413",
                                "message": "Request exceeds the size limit",
                            }
                        },
                        status_code=413,
                    )
                else:
                    logger.error(
                        "Request %s failed (%s)", request_id, type(error).__name__
                    )
                    response = JSONResponse(
                        {
                            "error": {
                                "code": "internal_error",
                                "message": "Internal server error",
                            }
                        },
                        status_code=500,
                    )
        try:
            response.headers["X-Request-ID"] = request_id
            route = getattr(request.scope.get("route"), "path", "unmatched")
            duration_ms = (perf_counter() - started) * 1000
            app.state.metrics.observe_http(
                request.method, route, response.status_code, duration_ms
            )
            logger.info(
                "Request %s %s %s status=%s duration_ms=%.2f",
                request_id,
                request.method,
                route,
                response.status_code,
                duration_ms,
            )
            return response
        finally:
            request_id_var.reset(token)

    register_error_handlers(app)
    app.include_router(router)
    app.include_router(identity_router)
    app.include_router(catalog_router)
    app.include_router(commerce_router)
    app.include_router(engagement_router)
    app.include_router(support_router)
    app.include_router(storefront)
    app.include_router(intelligence_router)
    app.include_router(compatibility_router)
    app.include_router(bundles_router)
    app.include_router(mission_router)
    app.include_router(twin_router)
    app.include_router(twin_admin_router)
    app.include_router(recovery_router)
    app.include_router(contract_router)
    app.include_router(sourcing_router)
    app.include_router(demo_router)
    return app
