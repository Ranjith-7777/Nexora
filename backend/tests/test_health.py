import pytest
from fastapi import Request
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

from nexora.core.config import Settings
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
        assert "GET" in response.headers["allow"].split(", ")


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


@pytest.mark.anyio
async def test_json_and_streaming_request_body_limits():
    app = create_app(Settings(json_byte_limit=10_000, image_byte_limit=100_000))

    @app.post("/test/echo")
    async def echo(request: Request):
        await request.body()
        return {"ok": True}

    async with AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    ) as test_client:
        bad_len = await test_client.post(
            "/test/echo",
            content=b"{}",
            headers={"Content-Type": "application/json", "Content-Length": "abc"},
        )
        assert bad_len.status_code == 400

        oversized_json = await test_client.post(
            "/test/echo",
            content=b'{"x":"' + (b"a" * 10_500) + b'"}',
            headers={"Content-Type": "application/json"},
        )
        assert oversized_json.status_code == 413

        async def large_stream():
            for _ in range(5):
                yield b"a" * 3_000

        chunked_json = await test_client.post(
            "/test/echo",
            content=large_stream(),
            headers={"Content-Type": "application/json"},
        )
        assert chunked_json.status_code == 413

        async def valid_multipart_stream():
            yield b'--bound\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\n\r\n'
            yield b"x" * 20_000
            yield b"\r\n--bound--\r\n"

        valid_stream = await test_client.post(
            "/test/echo",
            content=valid_multipart_stream(),
            headers={"Content-Type": "multipart/form-data; boundary=bound"},
        )
        assert valid_stream.status_code == 200

        async def oversized_multipart_stream():
            yield b'--bound\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\n\r\n'
            for _ in range(6):
                yield b"x" * 35_000
            yield b"\r\n--bound--\r\n"

        too_big_stream = await test_client.post(
            "/test/echo",
            content=oversized_multipart_stream(),
            headers={"Content-Type": "multipart/form-data; boundary=bound"},
        )
        assert too_big_stream.status_code == 413


@pytest.mark.anyio
async def test_metrics_access_control_and_request_id(test_engine):
    from alembic import command
    from pydantic import SecretStr
    from sqlalchemy.orm import sessionmaker

    from tests.conftest import alembic_config

    with test_engine.connect() as connection:
        command.upgrade(alembic_config(connection), "head")

    app = create_app(Settings(metrics_token=SecretStr("test-metrics-secret")))
    app.state.session_factory = sessionmaker(test_engine, expire_on_commit=False)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as test_client:
        health_res = await test_client.get(
            "/api/v1/health", headers={"X-Request-ID": "corr-12345678"}
        )
        assert health_res.status_code == 200
        assert health_res.headers["x-request-id"] == "corr-12345678"

        denied = await test_client.get("/api/v1/metrics")
        assert denied.status_code == 403

        wrong = await test_client.get(
            "/api/v1/metrics", headers={"Authorization": "Bearer wrong-token"}
        )
        assert wrong.status_code == 403

        allowed = await test_client.get(
            "/api/v1/metrics",
            headers={"Authorization": "Bearer test-metrics-secret"},
        )
        assert allowed.status_code == 200
        assert "nexora_http_requests_total" in allowed.text
        assert "nexora_http_request_duration_ms_count" in allowed.text
        assert "nexora_twin_jobs" in allowed.text
        assert "nexora_intelligence_embeddings" in allowed.text
        assert "nexora_orders_total" in allowed.text


@pytest.mark.anyio
async def test_a_host_without_required_settings_answers_unavailable(
    monkeypatch, caplog
):
    from nexora import asgi

    monkeypatch.setenv("NEXORA_ENVIRONMENT", "production")
    monkeypatch.setenv("NEXORA_PUBLIC_ORIGIN", "http://private-host.example")
    app = asgi.load_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        assert (await client.get("/api/v1/health")).status_code == 200
        for method, path in (("GET", "catalog/products"), ("POST", "auth/login")):
            answer = await client.request(method, f"/api/v1/{path}")
            assert answer.status_code == 503
            assert answer.json()["error"]["code"] == "http_503"
    assert "Configuration refused" in caplog.text
    assert "private-host" not in caplog.text + answer.text
