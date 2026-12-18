import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

from nexora.main import create_app


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    app = create_app()

    @app.get("/test/number/{number}")
    def expect_number(number: int) -> int:
        return number

    @app.get("/test/failure")
    def fail():
        raise RuntimeError("private failure detail")

    async with AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    ) as client:
        yield client


@pytest.mark.anyio
async def test_health(client):
    response = await client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "nexora-api"}
    assert response.headers["X-Request-ID"]


@pytest.mark.parametrize(
    ("method", "path", "status"),
    [
        ("GET", "/api/v1/missing", 404),
        ("POST", "/api/v1/health", 405),
    ],
)
@pytest.mark.anyio
async def test_http_error_envelope(client, method, path, status):
    response = await client.request(method, path)

    assert response.status_code == status
    assert response.json()["error"]["code"] == f"http_{status}"
    if status == 405:
        assert response.headers["allow"] == "GET"


@pytest.mark.parametrize(
    ("path", "status", "code", "message"),
    [
        ("/test/number/invalid", 422, "validation_error", "Invalid request"),
        ("/test/failure", 500, "internal_error", "Internal server error"),
    ],
)
@pytest.mark.anyio
async def test_error_hides_internal_details(client, path, status, code, message):
    response = await client.get(path)

    assert response.status_code == status
    assert response.json() == {"error": {"code": code, "message": message}}


def test_invalid_environment_rejects_startup(monkeypatch):
    monkeypatch.setenv("NEXORA_ENVIRONMENT", "invalid")

    with pytest.raises(ValidationError, match="environment"):
        create_app()


@pytest.mark.anyio
async def test_api_logs_route_templates_without_private_values(client, caplog):
    response = await client.get("/test/number/private-value?secret=private-query")
    assert response.status_code == 422
    failure = await client.get("/test/failure")
    assert failure.status_code == 500
    assert "private-value" not in caplog.text
    assert "private-query" not in caplog.text
    assert "private failure detail" not in caplog.text
    assert "RuntimeError" in caplog.text
