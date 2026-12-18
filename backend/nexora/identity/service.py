from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import UUID

from sqlalchemy import delete, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from nexora.core.config import Settings
from nexora.identity.models import (
    Address,
    AuditLog,
    AuthSession,
    RoleName,
    SellerProfile,
    User,
)
from nexora.identity.schemas import AddressInput, Login, Registration, SellerInput
from nexora.identity.security import (
    dummy_hash,
    hash_password,
    hash_token,
    password_hasher,
    verify_password,
)


def audit(db: Session, action: str, actor_id: UUID, subject_id: UUID) -> None:
    db.add(AuditLog(action=action, actor_id=actor_id, subject_id=subject_id))


def create_user(
    db: Session, data: Registration, role: RoleName = RoleName.CUSTOMER
) -> User | None:
    statement = (
        insert(User)
        .values(
            email=str(data.email).lower(),
            display_name=data.display_name,
            password_hash=hash_password(data.password),
            role_name=role,
        )
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User)
    )
    user = db.scalar(statement)
    if user is not None:
        audit(db, "user.created", user.id, user.id)
    return user


def verify_login(db: Session, credentials: Login) -> User | None:
    user = db.scalar(select(User).where(User.email == str(credentials.email).lower()))
    if not verify_password(
        credentials.password, user.password_hash if user else dummy_hash
    ):
        return None
    if user and password_hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hash_password(credentials.password)
    return user


@dataclass(frozen=True)
class TokenPair:
    access: str
    refresh: str
    access_seconds: int
    refresh_seconds: int


def issue_tokens(session: AuthSession, settings: Settings, now: datetime) -> TokenPair:
    access, refresh = token_urlsafe(32), token_urlsafe(32)
    session.access_hash = hash_token(access)
    session.refresh_hash = hash_token(refresh)
    session.access_expires_at = min(
        now + timedelta(seconds=settings.access_seconds), session.expires_at
    )
    return TokenPair(
        access,
        refresh,
        int((session.access_expires_at - now).total_seconds()),
        int((session.expires_at - now).total_seconds()),
    )


def start_session(db: Session, user: User, settings: Settings) -> TokenPair:
    now = datetime.now(UTC)
    session = AuthSession(
        user_id=user.id, expires_at=now + timedelta(seconds=settings.session_seconds)
    )
    tokens = issue_tokens(session, settings, now)
    db.add(session)
    db.flush()
    audit(db, "session.started", user.id, session.id)
    return tokens


def rotate_session(db: Session, refresh: str, settings: Settings) -> TokenPair | None:
    session = db.scalar(
        select(AuthSession)
        .where(AuthSession.refresh_hash == hash_token(refresh))
        .with_for_update()
    )
    now = datetime.now(UTC)
    if session is None or session.revoked_at is not None or session.expires_at <= now:
        return None
    return issue_tokens(session, settings, now)


def revoke_session(db: Session, access: str | None, refresh: str | None) -> None:
    filters = []
    if refresh:
        filters.append(AuthSession.refresh_hash == hash_token(refresh))
    if access:
        filters.append(AuthSession.access_hash == hash_token(access))
    if not filters:
        return
    sessions = db.scalars(
        select(AuthSession)
        .where(or_(*filters), AuthSession.revoked_at.is_(None))
        .order_by(AuthSession.id)
        .with_for_update()
    )
    now = datetime.now(UTC)
    for session in sessions:
        session.revoked_at = now
        audit(db, "session.revoked", session.user_id, session.id)


def prune_sessions(
    db: Session, *, revoked_retention_hours: int = 24, batch_limit: int = 500
) -> int:
    now = datetime.now(UTC)
    revoked_cutoff = now - timedelta(hours=revoked_retention_hours)
    victims = (
        select(AuthSession.id)
        .where(
            or_(
                AuthSession.expires_at < now,
                (AuthSession.revoked_at.is_not(None))
                & (AuthSession.revoked_at < revoked_cutoff),
            )
        )
        .order_by(AuthSession.expires_at, AuthSession.id)
        .limit(batch_limit)
    )
    result = db.execute(delete(AuthSession).where(AuthSession.id.in_(victims)))
    return result.rowcount or 0


def lookup_user(db: Session, access: str) -> User | None:
    now = datetime.now(UTC)
    return db.scalar(
        select(User)
        .join(AuthSession, AuthSession.user_id == User.id)
        .where(
            AuthSession.access_hash == hash_token(access),
            AuthSession.revoked_at.is_(None),
            AuthSession.access_expires_at > now,
        )
    )


def list_addresses(db: Session, owner: UUID) -> list[Address]:
    return list(
        db.scalars(
            select(Address)
            .where(Address.user_id == owner)
            .order_by(Address.created_at, Address.id)
        )
    )


def owned_address(db: Session, owner: UUID, address_id: UUID) -> Address | None:
    return db.scalar(
        select(Address).where(Address.id == address_id, Address.user_id == owner)
    )


def add_address(db: Session, owner: UUID, data: AddressInput) -> Address:
    address = Address(user_id=owner, **data.model_dump())
    db.add(address)
    db.flush()
    return address


def seller_for_user(db: Session, owner: UUID) -> SellerProfile | None:
    return db.scalar(select(SellerProfile).where(SellerProfile.user_id == owner))


def apply_as_seller(
    db: Session, applicant: User, data: SellerInput
) -> SellerProfile | None:
    seller = db.scalar(
        insert(SellerProfile)
        .values(user_id=applicant.id, **data.model_dump())
        .on_conflict_do_nothing(index_elements=[SellerProfile.user_id])
        .returning(SellerProfile)
    )
    if seller is not None:
        audit(db, "seller.applied", applicant.id, seller.id)
    return seller


def pending_sellers(db: Session) -> list[SellerProfile]:
    return list(
        db.scalars(
            select(SellerProfile)
            .where(SellerProfile.status == "pending")
            .order_by(SellerProfile.created_at, SellerProfile.id)
            .limit(100)
        )
    )


def approve_seller(db: Session, admin: User, seller_id: UUID) -> SellerProfile | None:
    seller = db.get(SellerProfile, seller_id, with_for_update=True)
    if seller is None:
        return None
    if seller.status == "approved":
        return seller
    applicant = db.get(User, seller.user_id, with_for_update=True)
    if applicant is None or applicant.role_name != RoleName.CUSTOMER:
        return None
    applicant.role_name = RoleName.SELLER
    seller.status = "approved"
    seller.approved_at = datetime.now(UTC)
    seller.approved_by = admin.id
    audit(db, "seller.approved", admin.id, seller.id)
    return seller
