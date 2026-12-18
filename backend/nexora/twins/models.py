from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexora.db.base import Base, Created, Identified


class TwinJob(Identified, Created, Base):
    __tablename__ = "twin_jobs"
    __table_args__ = (
        UniqueConstraint("mission_id", "source_key"),
        CheckConstraint("status IN ('pending', 'processed', 'failed')", name="status"),
        CheckConstraint("attempts >= 0", name="attempts"),
        Index("ix_twin_jobs_status_available_at", "status", "available_at"),
        Index("ix_twin_jobs_mission_status", "mission_id", "status"),
        Index("ix_twin_jobs_status_processed_at", "status", "processed_at"),
    )

    mission_id: Mapped[UUID] = mapped_column(index=True)
    source_key: Mapped[str] = mapped_column(String(120))
    source_kind: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(16), server_default="pending")
    attempts: Mapped[int] = mapped_column(server_default="0")
    available_at: Mapped[datetime] = mapped_column(server_default=func.now())
    processed_at: Mapped[datetime | None]
    error_kind: Mapped[str | None] = mapped_column(String(80))


class TwinRevision(Identified, Created, Base):
    __tablename__ = "twin_revisions"
    __table_args__ = (UniqueConstraint("mission_id", "number"),)

    mission_id: Mapped[UUID] = mapped_column(
        ForeignKey("shopping_missions.id"), index=True
    )
    number: Mapped[int]
    source_kind: Mapped[str] = mapped_column(String(80))
    source_job_id: Mapped[UUID] = mapped_column(ForeignKey("twin_jobs.id"), unique=True)
    digest: Mapped[str] = mapped_column(String(64))
    snapshot: Mapped[dict] = mapped_column(JSONB)
