import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from threading import Event, Thread
from time import perf_counter
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import sessionmaker

from nexora.api.errors import register_error_handlers
from nexora.api.health import router
from nexora.bundles.api import router as bundles_router
from nexora.catalog.api import router as catalog_router
from nexora.commerce.api import router as commerce_router
from nexora.compatibility.api import router as compatibility_router
from nexora.contracts.api import router as contract_router
from nexora.core.config import Settings
from nexora.core.logging import configure_logging
from nexora.db.session import database_engine
from nexora.identity.api import router as identity_router
from nexora.identity.throttle import LoginThrottle
from nexora.intelligence.api import router as intelligence_router
from nexora.intelligence.model import OpenClipEncoder
from nexora.intelligence.pipeline import index_catalogue
from nexora.intelligence.scene import SceneDetector
from nexora.missions.api import router as mission_router
from nexora.recovery.api import demo_router
from nexora.recovery.api import router as recovery_router
from nexora.sourcing.api import router as sourcing_router
from nexora.twins.api import admin_router as twin_admin_router
from nexora.twins.api import router as twin_router

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    url = settings.db_url
    engine = database_engine(url) if url is not None else None
    encoder = OpenClipEncoder(settings)
    requested = Event()
    shutdown = Event()
    factory = sessionmaker(engine, expire_on_commit=False) if engine else None

    def index_loop():
        while not shutdown.is_set():
            requested.clear()
            try:
                counts = index_catalogue(factory, encoder, settings)
                logger.info("Catalogue embedding scan: %s", counts)
            except Exception as error:
                logger.warning(
                    "Catalogue embedding scan failed (%s)", type(error).__name__
                )
            requested.wait(60)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        configure_logging(settings.log_level)
        logger.info("Starting Nexora API in %s", settings.environment)
        worker = None
        if settings.intelligence_enabled and factory:
            worker = Thread(target=index_loop, name="catalogue-embeddings", daemon=True)
            worker.start()
        try:
            yield
        finally:
            shutdown.set()
            requested.set()
            if worker:
                worker.join(timeout=2)
            if engine is not None:
                engine.dispose()

    app = FastAPI(title="Nexora API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.session_factory = factory
    app.state.encoder = encoder
    app.state.detector = SceneDetector(settings)
    app.state.index_requested = requested
    app.state.login_throttle = LoginThrottle()

    @app.middleware("http")
    async def bound_multipart(request: Request, call_next):
        request_id = str(uuid4())
        started = perf_counter()
        response = None
        if request.headers.get("content-type", "").startswith("multipart/form-data"):
            length = request.headers.get("content-length", "")
            if not length.isdigit() or int(length) > settings.image_byte_limit + 50_000:
                response = JSONResponse(
                    {
                        "error": {
                            "code": "http_413",
                            "message": "Upload exceeds the request limit",
                        }
                    },
                    status_code=413,
                )
        if response is None:
            try:
                response = await call_next(request)
            except Exception as error:
                logger.error("Request %s failed (%s)", request_id, type(error).__name__)
                response = JSONResponse(
                    {
                        "error": {
                            "code": "internal_error",
                            "message": "Internal server error",
                        }
                    },
                    status_code=500,
                )
        response.headers["X-Request-ID"] = request_id
        route = getattr(request.scope.get("route"), "path", "unmatched")
        logger.info(
            "Request %s %s %s status=%s duration_ms=%.2f",
            request_id,
            request.method,
            route,
            response.status_code,
            (perf_counter() - started) * 1000,
        )
        return response

    register_error_handlers(app)
    app.include_router(router)
    app.include_router(identity_router)
    app.include_router(catalog_router)
    app.include_router(commerce_router)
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
