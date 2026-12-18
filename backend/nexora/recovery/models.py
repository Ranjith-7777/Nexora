from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexora.db.base import Base, Created, Identified


class RecoveryProposal(Identified, Created, Base):
    __tablename__ = "recovery_proposals"
    __table_args__ = (
        UniqueConstraint("mission_id", "number"),
        UniqueConstraint(
            "mission_id", "basis", name="uq_recovery_proposals_mission_basis"
        ),
        CheckConstraint(
            "state IN ('proposed','unavailable','approved','rejected','applied','stale')",
            name="state",
        ),
    )

    mission_id: Mapped[UUID] = mapped_column(
        ForeignKey("shopping_missions.id"), index=True
    )
    number: Mapped[int]
    basis: Mapped[str] = mapped_column(String(64))
    twin_revision: Mapped[int]
    state: Mapped[str] = mapped_column(String(12))
    snapshot: Mapped[dict] = mapped_column(JSONB)
    approved_alternative: Mapped[int | None]
    applied_version: Mapped[int | None]
    idempotency_key: Mapped[UUID | None]
    checkout_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("checkouts.id"), unique=True
    )
