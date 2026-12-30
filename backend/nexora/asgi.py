"""Module-level ASGI application for hosts that import one, such as Vercel."""

import logging

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from nexora.main import create_app

logger = logging.getLogger(__name__)


def unready_app() -> FastAPI:
    """Answers for a deployment that lacks a required setting.

    A server stops at startup and its operator sees why. A serverless host would
    show each visitor a crash instead, so it gets the usual error envelope.
    """
    app = FastAPI(title="Nexora API", docs_url=None, openapi_url=None)

    @app.get("/api/v1/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "service": "nexora-api"}

    @app.api_route(
        "/{path:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]
    )
    def unavailable(path: str) -> JSONResponse:
        return JSONResponse(
            {
                "error": {
                    "code": "http_503",
                    "message": "The shop is not connected yet. Please come back soon.",
                }
            },
            503,
            {"Cache-Control": "no-store", "Retry-After": "300"},
        )

    return app


def load_app() -> FastAPI:
    try:
        return create_app()
    except ValidationError as error:
        # Only the rule that failed. The values can be credentials.
        for problem in error.errors(include_input=False, include_url=False):
            logger.error("Configuration refused: %s", problem["msg"])
        return unready_app()


app = load_app()
