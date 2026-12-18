from datetime import datetime
from uuid import UUID

from pgvector.sqlalchemy import Vector
from sqlalchemy import CheckConstraint, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from nexora.db.base import Base, Identified
from nexora.intelligence.model import DIMENSION


class ProductEmbedding(Identified, Base):
    __tablename__ = "product_embeddings"
    __table_args__ = (
        UniqueConstraint("product_id", "identity", "source_key"),
        CheckConstraint("modality IN ('text', 'image')", name="modality"),
        CheckConstraint("status IN ('ready', 'failed', 'stale')", name="status"),
        CheckConstraint(
            "(status <> 'ready') OR vector IS NOT NULL", name="ready_vector"
        ),
    )

    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True
    )
    identity: Mapped[str] = mapped_column(String(300), index=True)
    source_key: Mapped[str] = mapped_column(String(64))
    modality: Mapped[str] = mapped_column(String(8))
    source_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(12))
    vector: Mapped[list[float] | None] = mapped_column(Vector(DIMENSION))
    generated_at: Mapped[datetime] = mapped_column(server_default=func.now())
    failure: Mapped[str | None] = mapped_column(String(120))
