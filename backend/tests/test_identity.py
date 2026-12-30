import asyncio
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from alembic import command
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from nexora.core.config import Settings
from nexora.identity.api import ACCESS_COOKIE, REFRESH_COOKIE
from nexora.identity.models import AuditLog, AuthSession, RoleName, User
from nexora.identity.schemas import Registration
from nexora.identity.security import hash_token, verify_password
from nexora.identity.service import create_user, prune_sessions
from nexora.identity.throttle import DistributedThrottle
from nexora.main import create_app
from tests.conftest import alembic_config

ORIGIN = "https://nexora.example.com"
HEADERS = {"Origin": ORIGIN, "X-Nexora-Request": "1"}
PASSWORD = "A test-only password 42"
ADDRESS = {
    "recipient": "Amira Rao",
    "line1": "123 Test Street",
    "city": "Kochi",
    "postal_code": "682001",
    "country_code": "IN",
}
APPLICATION = {"business_name": "Ash Studio", "description": "Sample furnishing studio"}
pytestmark = pytest.mark.anyio


@pytest.fixture
async def clients(test_engine):
    with test_engine.connect() as connection:
        command.upgrade(alembic_config(connection), "head")
    app = create_app(Settings(environment="test", public_origin=ORIGIN))
    app.state.session_factory = sessionmaker(test_engine, expire_on_commit=False)

    def client(headers=HEADERS):
        return AsyncClient(
            transport=ASGITransport(app=app), base_url=ORIGIN, headers=headers
        )

    return client


async def register(client, email="buyer@example.com", **extra):
    return await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "display_name": "Amira", **extra},
    )


async def login(client, email="buyer@example.com", password=PASSWORD):
    return await client.post(
        "/api/v1/auth/login", json={"email": email, "password": password}
    )


async def test_registration_and_password_hashing(clients, test_engine):
    async with clients() as client:
        response = await register(client, "Buyer@Example.com")
        assert response.status_code == 201, response.text
        assert response.json()["email"] == "buyer@example.com"
        assert response.json()["role_name"] == "CUSTOMER"
        assert response.headers["cache-control"] == "no-store"
        assert "password_hash" not in response.json()
        assert (await register(client, "BUYER@example.COM")).status_code == 409
    with Session(test_engine) as db:
        user = db.scalar(select(User))
        assert user.password_hash.startswith("$argon2id$")
        assert verify_password(PASSWORD, user.password_hash)
        assert user.password_hash != PASSWORD


async def test_login_and_invalid_credentials(clients, test_engine):
    async with clients() as client:
        await register(client)
        wrong = await login(client, password="wrong")
        missing = await login(client, email="unknown@example.com")
        assert wrong.status_code == missing.status_code == 401
        assert wrong.json() == missing.json()
        response = await login(client)
        assert response.status_code == 200, response.text
        assert len(response.headers.get_list("set-cookie")) == 2
        for cookie in response.headers.get_list("set-cookie"):
            assert all(
                flag in cookie.lower()
                for flag in ("httponly", "secure", "samesite=strict")
            )
        assert (await client.get("/api/v1/auth/me")).json() == response.json()
        with Session(test_engine) as db:
            session = db.scalar(select(AuthSession))
            assert session.access_hash == hash_token(client.cookies.get(ACCESS_COOKIE))
            assert session.refresh_hash == hash_token(
                client.cookies.get(REFRESH_COOKIE)
            )


async def test_invalid_expired_and_rotated_tokens(clients, test_engine):
    async with clients() as client, clients() as replay:
        assert (await client.get("/api/v1/auth/me")).status_code == 401
        assert (
            await client.get(
                "/api/v1/auth/me", headers={"Cookie": f"{ACCESS_COOKIE}=invalid"}
            )
        ).status_code == 401
        await register(client)
        await login(client)
        old_access = client.cookies.get(ACCESS_COOKIE)
        old_refresh = client.cookies.get(REFRESH_COOKIE)
        with test_engine.begin() as connection:
            connection.execute(
                update(AuthSession).values(
                    access_expires_at=datetime.now(UTC) - timedelta(seconds=1)
                )
            )
        assert (await client.get("/api/v1/auth/me")).status_code == 401
        assert (await client.post("/api/v1/auth/refresh")).status_code == 204
        assert client.cookies.get(ACCESS_COOKIE) != old_access
        assert client.cookies.get(REFRESH_COOKIE) != old_refresh
        assert (
            await replay.post(
                "/api/v1/auth/refresh",
                headers={"Cookie": f"{REFRESH_COOKIE}={old_refresh}"},
            )
        ).status_code == 401
        assert (await client.get("/api/v1/auth/me")).status_code == 200
        with test_engine.begin() as connection:
            expired = datetime.now(UTC) - timedelta(seconds=1)
            connection.execute(
                update(AuthSession).values(
                    expires_at=expired, access_expires_at=expired
                )
            )
        assert (await client.post("/api/v1/auth/refresh")).status_code == 401


async def test_concurrent_refresh_has_one_winner(clients):
    async with clients() as original, clients() as first, clients() as second:
        await register(original)
        await login(original)
        header = {"Cookie": f"{REFRESH_COOKIE}={original.cookies.get(REFRESH_COOKIE)}"}
        responses = await asyncio.gather(
            first.post("/api/v1/auth/refresh", headers=header),
            second.post("/api/v1/auth/refresh", headers=header),
        )
        assert sorted(response.status_code for response in responses) == [204, 401]


async def test_logout_revokes_both_tokens_and_is_idempotent(clients, test_engine):
    async with clients() as client, clients() as replay:
        await register(client)
        await login(client)
        access = client.cookies.get(ACCESS_COOKIE)
        refresh = client.cookies.get(REFRESH_COOKIE)
        assert (await client.post("/api/v1/auth/logout")).status_code == 204
        assert client.cookies.get(ACCESS_COOKIE) is None
        assert client.cookies.get(REFRESH_COOKIE) is None
        assert (await client.post("/api/v1/auth/logout")).status_code == 204
        assert (
            await replay.get(
                "/api/v1/auth/me", headers={"Cookie": f"{ACCESS_COOKIE}={access}"}
            )
        ).status_code == 401
        assert (
            await replay.post(
                "/api/v1/auth/refresh",
                headers={"Cookie": f"{REFRESH_COOKIE}={refresh}"},
            )
        ).status_code == 401
    with Session(test_engine) as db:
        assert db.scalar(select(AuthSession)).revoked_at is not None
        assert db.scalar(select(AuditLog).where(AuditLog.action == "session.revoked"))


async def test_csrf_rejects_untrusted_origin_and_missing_header(clients):
    async with clients(headers={"Origin": ORIGIN}) as no_header, clients() as client:
        assert (await register(no_header)).status_code == 403
        await register(client)
        await login(client)
        for origin in ("https://nexora.example.com.evil.example", "null"):
            response = await client.patch(
                "/api/v1/account/profile",
                json={"display_name": "Unwanted"},
                headers={"Origin": origin},
            )
            assert response.status_code == 403
        assert (await client.get("/api/v1/auth/me")).json()["display_name"] == "Amira"


async def test_registration_rejects_roles_and_customers_cannot_approve(clients):
    async with clients() as client:
        assert (await register(client, role_name="ADMIN")).status_code == 422
        assert (await register(client, role="SELLER")).status_code == 422
        assert (await client.get("/api/v1/account/addresses")).status_code == 401
        assert (
            await client.get("/api/v1/admin/seller-applications")
        ).status_code == 401
        await register(client)
        await login(client)
        response = await client.post("/api/v1/seller/onboarding", json=APPLICATION)
        assert response.status_code == 201, response.text
        assert response.json()["status"] == "pending"
        assert (
            await client.post("/api/v1/seller/onboarding", json=APPLICATION)
        ).status_code == 409
        profile = response.json()["id"]
        assert (
            await client.post(f"/api/v1/admin/seller-applications/{profile}/approve")
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/seller/profiles/{profile}")
        ).status_code == 403
        assert (await client.get("/api/v1/auth/me")).json()["role_name"] == "CUSTOMER"


async def test_address_and_profile_ownership(clients):
    async with clients() as owner, clients() as other:
        await register(owner)
        await login(owner)
        await register(other, "other@example.com")
        await login(other, "other@example.com")
        response = await owner.post("/api/v1/account/addresses", json=ADDRESS)
        assert response.status_code == 201, response.text
        endpoint = f"/api/v1/account/addresses/{response.json()['id']}"
        assert (await other.get("/api/v1/account/addresses")).json() == []
        assert (await other.put(endpoint, json=ADDRESS)).status_code == 404
        assert (await other.delete(endpoint)).status_code == 404
        assert (await owner.put(endpoint, json={**ADDRESS, "city": "Chennai"})).json()[
            "city"
        ] == "Chennai"
        assert (
            await owner.patch(
                "/api/v1/account/profile", json={"display_name": "A. Rao"}
            )
        ).status_code == 200
        assert (await owner.get("/api/v1/auth/me")).json()["display_name"] == "A. Rao"
        assert (await owner.delete(endpoint)).status_code == 204


async def test_administrator_approval_and_seller_isolation(clients, test_engine):
    with Session(test_engine) as db, db.begin():
        create_user(
            db,
            Registration(
                email="operator@example.com", display_name="Operator", password=PASSWORD
            ),
            RoleName.ADMIN,
        )
    async with clients() as admin, clients() as first, clients() as other:
        assert (await login(admin, "operator@example.com")).json()[
            "role_name"
        ] == "ADMIN"
        profiles = []
        for index, buyer in enumerate((first, other), 1):
            email = f"seller{index}@example.com"
            await register(buyer, email)
            await login(buyer, email)
            profile = await buyer.post("/api/v1/seller/onboarding", json=APPLICATION)
            profiles.append(profile.json()["id"])
        assert len((await admin.get("/api/v1/admin/seller-applications")).json()) == 2
        for profile in profiles:
            approval_path = f"/api/v1/admin/seller-applications/{profile}/approve"
            assert (await admin.post(approval_path)).json()["status"] == "approved"
            assert (await admin.post(approval_path)).status_code == 200
        assert (await first.get("/api/v1/auth/me")).json()["role_name"] == "SELLER"
        assert (await first.get("/api/v1/admin/seller-applications")).status_code == 403
        assert (
            await first.get(f"/api/v1/seller/profiles/{profiles[1]}")
        ).status_code == 404
        assert (
            await first.put(f"/api/v1/seller/profiles/{profiles[1]}", json=APPLICATION)
        ).status_code == 404
        result = await first.put(
            f"/api/v1/seller/profiles/{profiles[0]}",
            json={**APPLICATION, "business_name": "Ash Workshop"},
        )
        assert result.json()["business_name"] == "Ash Workshop"
    with Session(test_engine) as db:
        audit = list(
            db.scalars(select(AuditLog).where(AuditLog.action == "seller.approved"))
        )
        assert {row.subject_id for row in audit} == {
            UUID(profile) for profile in profiles
        }
        assert len(audit) == 2


async def test_prune_sessions_removes_expired_and_old_revoked_only(test_engine):
    with Session(test_engine) as db, db.begin():
        command.upgrade(alembic_config(db.connection()), "head")
    now = datetime.now(UTC)
    with Session(test_engine) as db, db.begin():
        user = create_user(
            db,
            Registration(
                email="prune@example.com", display_name="Prune User", password=PASSWORD
            ),
        )
        db.flush()
        active = AuthSession(
            user_id=user.id,
            access_hash=hash_token("active-a"),
            refresh_hash=hash_token("active-r"),
            access_expires_at=now + timedelta(minutes=10),
            expires_at=now + timedelta(days=7),
        )
        expired = AuthSession(
            user_id=user.id,
            access_hash=hash_token("exp-a"),
            refresh_hash=hash_token("exp-r"),
            access_expires_at=now - timedelta(hours=2),
            expires_at=now - timedelta(hours=1),
        )
        old_revoked = AuthSession(
            user_id=user.id,
            access_hash=hash_token("old-rev-a"),
            refresh_hash=hash_token("old-rev-r"),
            access_expires_at=now + timedelta(minutes=10),
            expires_at=now + timedelta(days=7),
            revoked_at=now - timedelta(hours=48),
        )
        recent_revoked = AuthSession(
            user_id=user.id,
            access_hash=hash_token("rec-rev-a"),
            refresh_hash=hash_token("rec-rev-r"),
            access_expires_at=now + timedelta(minutes=10),
            expires_at=now + timedelta(days=7),
            revoked_at=now - timedelta(hours=1),
        )
        db.add_all([active, expired, old_revoked, recent_revoked])
        db.flush()
        active_id, recent_id = active.id, recent_revoked.id

    with Session(test_engine) as db, db.begin():
        assert prune_sessions(db, revoked_retention_hours=24, batch_limit=1) == 1
    with Session(test_engine) as db, db.begin():
        assert prune_sessions(db, revoked_retention_hours=24, batch_limit=1) == 1
    with Session(test_engine) as db, db.begin():
        assert prune_sessions(db, revoked_retention_hours=24, batch_limit=1) == 0
        remaining = {row.id for row in db.scalars(select(AuthSession))}
        assert remaining == {active_id, recent_id}


async def test_auth_rate_limits_and_authorization_boundaries(clients, test_engine):
    async with clients() as client:
        # Tight limit to verify 429 enforcement on register and refresh without tripping other tests.
        app = client._transport.app
        app.state.register_throttle = DistributedThrottle(
            "test-reg", attempts=2, window_seconds=60
        )
        app.state.refresh_throttle = DistributedThrottle(
            "test-ref", attempts=2, window_seconds=60
        )
        assert (await register(client, "r1@example.com")).status_code == 201
        assert (await register(client, "r2@example.com")).status_code == 201
        limited_reg = await register(client, "r3@example.com")
        assert limited_reg.status_code == 429
        assert "Retry-After" in limited_reg.headers

        # Visitors without a session share an address with others, so they must not
        # use up its attempts. Guessing a session is still limited.
        for _ in range(3):
            assert (await client.post("/api/v1/auth/refresh")).status_code == 401
        guess = {"Cookie": f"{REFRESH_COOKIE}=guess"}
        for expected in (401, 401, 429):
            answer = await client.post("/api/v1/auth/refresh", headers=guess)
            assert answer.status_code == expected
        session = await client.get("/api/v1/auth/session")
        assert session.json() == {"user": None, "renewable": False}
        session = await client.get("/api/v1/auth/session", headers=guess)
        assert session.json() == {"user": None, "renewable": True}

        # Authorization & CSRF header boundaries.
        assert (await login(client, "r1@example.com")).status_code == 200
        session = (await client.get("/api/v1/auth/session")).json()
        assert session["user"]["email"] == "r1@example.com"
        assert session["renewable"] is False
        assert (await client.get("/api/v1/admin/twin-events")).status_code == 403
        assert (await client.get("/api/v1/seller/sourcing")).status_code == 403
        no_header = await client.post(
            "/api/v1/account/addresses",
            json=ADDRESS,
            headers={"Origin": ORIGIN, "X-Nexora-Request": "0"},
        )
        assert no_header.status_code == 403
