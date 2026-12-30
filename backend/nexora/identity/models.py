from datetime import datetime
from enum import StrEnum
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexora.db.base import Base, Created, Identified


class RoleName(StrEnum):
    CUSTOMER = "CUSTOMER"
    SELLER = "SELLER"
    ADMIN = "ADMIN"


class Role(Base):
    __tablename__ = "roles"
    __table_args__ = (
        CheckConstraint("name IN ('CUSTOMER', 'SELLER', 'ADMIN')", name="known"),
    )

    name: Mapped[str] = mapped_column(String(16), primary_key=True)


class User(Identified, Created, Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("email = lower(btrim(email))", name="normalized_email"),
    )

    email: Mapped[str] = mapped_column(String(254), unique=True)
    display_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(Text)
    role_name: Mapped[str] = mapped_column(ForeignKey("roles.name"), index=True)


class Address(Identified, Created, Base):
    __tablename__ = "user_addresses"
    __table_args__ = (
        CheckConstraint("country_code ~ '^[A-Z]{2}$'", name="country_code"),
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    recipient: Mapped[str] = mapped_column(String(120))
    line1: Mapped[str] = mapped_column(String(160))
    line2: Mapped[str | None] = mapped_column(String(160))
    city: Mapped[str] = mapped_column(String(100))
    region: Mapped[str | None] = mapped_column(String(100))
    postal_code: Mapped[str] = mapped_column(String(24))
    country_code: Mapped[str] = mapped_column(String(2))


class SellerProfile(Identified, Created, Base):
    __tablename__ = "seller_profiles"
    __table_args__ = (
        CheckConstraint(
            "(status = 'pending' AND approved_at IS NULL AND approved_by IS NULL) OR "
            "(status = 'approved' AND approved_at IS NOT NULL AND (approved_by IS NOT NULL OR synthetic))",
            name="approval_state",
        ),
    )

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), unique=True)
    business_name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(
        String(16), index=True, server_default="pending"
    )
    approved_at: Mapped[datetime | None]
    synthetic: Mapped[bool] = mapped_column(server_default="false")
    approved_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"), index=True)


class AuthSession(Identified, Created, Base):
    __tablename__ = "auth_sessions"
    __table_args__ = (
        CheckConstraint(
            "access_expires_at <= expires_at", name="access_inside_session"
        ),
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    access_hash: Mapped[str] = mapped_column(String(64), unique=True)
    refresh_hash: Mapped[str] = mapped_column(String(64), unique=True)
    access_expires_at: Mapped[datetime]
    expires_at: Mapped[datetime] = mapped_column(index=True)
    revoked_at: Mapped[datetime | None]
    device: Mapped[str | None] = mapped_column(String(160))


class PasswordRecovery(Identified, Created, Base):
    """A customer's request to regain access. An operator issues the link."""

    __tablename__ = "password_recoveries"
    __table_args__ = (
        CheckConstraint(
            "(token_hash IS NULL) = (expires_at IS NULL)", name="link_has_expiry"
        ),
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    issued_by: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    expires_at: Mapped[datetime | None]
    used_at: Mapped[datetime | None]


class AuditLog(Identified, Created, Base):
    __tablename__ = "audit_logs"

    actor_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    action: Mapped[str] = mapped_column(String(80))
    subject_id: Mapped[UUID] = mapped_column(index=True)
    details: Mapped[dict] = mapped_column(JSONB, server_default="{}")
