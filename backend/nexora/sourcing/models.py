from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexora.db.base import Base, Created, Identified


class Request(Identified, Created, Base):
    __tablename__ = "sourcing_requests"
    __table_args__ = (
        CheckConstraint("state IN ('open','accepted','closed')", name="state"),
        Index("ix_sourcing_requests_state_expiry", "state", "expires_at"),
    )
    mission_id: Mapped[UUID] = mapped_column(
        ForeignKey("shopping_missions.id"), index=True
    )
    revision: Mapped[int]
    title: Mapped[str] = mapped_column(String(120))
    expires_at: Mapped[datetime]
    invitations: Mapped[list] = mapped_column(JSONB)
    requirements: Mapped[dict] = mapped_column(JSONB)
    state: Mapped[str] = mapped_column(String(12), server_default="open")


class Bid(Identified, Created, Base):
    __tablename__ = "sourcing_bids"
    __table_args__ = (
        CheckConstraint("state IN ('open','withdrawn','accepted')", name="state"),
        Index("ix_sourcing_bids_seller_request", "seller_id", "request_id"),
    )
    request_id: Mapped[UUID] = mapped_column(
        ForeignKey("sourcing_requests.id"), index=True
    )
    seller_id: Mapped[UUID] = mapped_column(
        ForeignKey("seller_profiles.id"), index=True
    )
    expires_at: Mapped[datetime]
    lines: Mapped[list] = mapped_column(JSONB)
    state: Mapped[str] = mapped_column(String(12), server_default="open")


class Composition(Identified, Created, Base):
    __tablename__ = "sourcing_compositions"
    __table_args__ = (
        CheckConstraint(
            "state IN ('quoted','accepted','purchasing','confirmed','partial','fulfilled','at_risk','compensated','failed')",
            name="state",
        ),
    )
    request_id: Mapped[UUID] = mapped_column(
        ForeignKey("sourcing_requests.id"), index=True
    )
    state: Mapped[str] = mapped_column(String(16), server_default="quoted")
    snapshot: Mapped[dict] = mapped_column(JSONB)
    bundle_version: Mapped[int | None]
    checkout_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("checkouts.id"), unique=True
    )


class Attempt(Identified, Created, Base):
    __tablename__ = "sourcing_attempts"
    __table_args__ = (UniqueConstraint("composition_id", "key"),)
    composition_id: Mapped[UUID] = mapped_column(
        ForeignKey("sourcing_compositions.id"), index=True
    )
    key: Mapped[UUID]
    request_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16))
    details: Mapped[dict] = mapped_column(JSONB)
