from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexora.catalog.models import MONEY
from nexora.db.base import Base, Created, Identified

STATES = (
    "DRAFT",
    "PLANNING",
    "AWAITING_APPROVAL",
    "APPROVED",
    "PURCHASING",
    "PARTIALLY_FULFILLED",
    "FULFILLED",
    "AT_RISK",
    "CANCELLED",
    "FAILED",
)


class Mission(Identified, Created, Base):
    __tablename__ = "shopping_missions"
    __table_args__ = (
        CheckConstraint(f"state IN {STATES}", name="state"),
        CheckConstraint("domain IN ('pc', 'home')", name="domain"),
        CheckConstraint("budget >= 0 AND budget <> 'NaN'::numeric", name="budget"),
    )

    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    domain: Mapped[str] = mapped_column(String(8))
    intent: Mapped[str] = mapped_column(Text)
    budget: Mapped[Decimal] = mapped_column(MONEY)
    deadline: Mapped[date]
    state: Mapped[str] = mapped_column(String(24), server_default="DRAFT", index=True)
    revision: Mapped[int] = mapped_column(server_default="1")
    approved_version: Mapped[int | None]
    requirements: Mapped[dict] = mapped_column(JSONB)
    reference: Mapped[dict | None] = mapped_column(JSONB)


class BundleVersion(Identified, Created, Base):
    __tablename__ = "mission_bundle_versions"
    __table_args__ = (UniqueConstraint("mission_id", "number"),)

    mission_id: Mapped[UUID] = mapped_column(
        ForeignKey("shopping_missions.id"), index=True
    )
    number: Mapped[int]
    revision: Mapped[int]
    generation: Mapped[UUID]
    reason: Mapped[str] = mapped_column(String(300))
    solver_status: Mapped[str] = mapped_column(String(20))
    snapshot: Mapped[dict] = mapped_column(JSONB)


class MissionEvent(Identified, Created, Base):
    __tablename__ = "mission_events"
    __table_args__ = (
        UniqueConstraint("mission_id", "dedupe_key"),
        UniqueConstraint("mission_id", "sequence", name="uq_mission_event_sequence"),
    )

    mission_id: Mapped[UUID] = mapped_column(
        ForeignKey("shopping_missions.id"), index=True
    )
    kind: Mapped[str] = mapped_column(String(48))
    dedupe_key: Mapped[str | None] = mapped_column(String(180))
    sequence: Mapped[int]
    details: Mapped[dict] = mapped_column(JSONB)


class Purchase(Identified, Created, Base):
    __tablename__ = "mission_purchases"
    __table_args__ = (UniqueConstraint("mission_id", "idempotency_key"),)

    mission_id: Mapped[UUID] = mapped_column(
        ForeignKey("shopping_missions.id"), index=True
    )
    checkout_id: Mapped[UUID] = mapped_column(ForeignKey("checkouts.id"), unique=True)
    idempotency_key: Mapped[UUID]
    bundle_version: Mapped[int]
