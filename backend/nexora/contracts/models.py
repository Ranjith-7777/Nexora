from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexora.catalog.models import MONEY
from nexora.db.base import Base, Created, Identified


class Contract(Identified, Created, Base):
    __tablename__ = "shopping_contracts"
    __table_args__ = (
        UniqueConstraint("mission_id", "version"),
        CheckConstraint(
            "state IN ('draft','active','revoked','expired','executed')", name="state"
        ),
        CheckConstraint("mode IN ('notify','simulate_purchase')", name="mode"),
        CheckConstraint(
            "spending_limit >= 0 AND spending_limit <> 'NaN'::numeric", name="limit"
        ),
    )

    mission_id: Mapped[UUID] = mapped_column(
        ForeignKey("shopping_missions.id"), index=True
    )
    version: Mapped[int]
    name: Mapped[str] = mapped_column(String(120))
    rules: Mapped[list] = mapped_column(JSONB)
    mode: Mapped[str] = mapped_column(String(20))
    spending_limit: Mapped[Decimal] = mapped_column(MONEY)
    expires_at: Mapped[datetime]
    state: Mapped[str] = mapped_column(String(12), server_default="draft")
    authorized_version: Mapped[int | None]
    address_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("user_addresses.id", ondelete="SET NULL")
    )
    authorized_at: Mapped[datetime | None]


class Evaluation(Identified, Created, Base):
    __tablename__ = "contract_evaluations"
    __table_args__ = (UniqueConstraint("contract_id", "fingerprint"),)

    contract_id: Mapped[UUID] = mapped_column(
        ForeignKey("shopping_contracts.id"), index=True
    )
    fingerprint: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(20))
    evidence: Mapped[dict] = mapped_column(JSONB)
    checkout_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("checkouts.id"), unique=True
    )
