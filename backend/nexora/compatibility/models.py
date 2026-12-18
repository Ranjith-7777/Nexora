from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    LargeBinary,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, deferred, mapped_column

from nexora.db.base import Base, Created, Identified

RELATIONSHIPS = (
    "depends_on",
    "compatible_with",
    "incompatible_with",
    "requires_accessory",
    "optional_accessory",
    "alternative_to",
    "replaces",
    "complements",
)


class Relationship(Identified, Created, Base):
    __tablename__ = "product_relationships"
    __table_args__ = (
        UniqueConstraint("source_id", "target_id", "kind"),
        CheckConstraint("source_id <> target_id", name="distinct_products"),
        CheckConstraint(f"kind IN {RELATIONSHIPS}", name="kind"),
    )

    source_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True
    )
    target_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(24))
    explanation: Mapped[str] = mapped_column(String(500))


class OwnedProduct(Identified, Created, Base):
    __tablename__ = "owned_products"
    __table_args__ = (UniqueConstraint("id", "owner_id"),)

    owner_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    product_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("products.id", ondelete="SET NULL"), index=True
    )
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(80))
    attributes: Mapped[dict] = mapped_column(JSONB)
    has_photo: Mapped[bool] = mapped_column(server_default="false")
    photo: Mapped[bytes | None] = deferred(mapped_column(LargeBinary))


class Configuration(Identified, Created, Base):
    __tablename__ = "compatibility_configurations"
    __table_args__ = (
        UniqueConstraint("id", "owner_id"),
        CheckConstraint("domain IN ('pc', 'home')", name="domain"),
    )

    owner_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    domain: Mapped[str] = mapped_column(String(8))
    requirements: Mapped[dict] = mapped_column(JSONB)


class ConfigurationItem(Base):
    __tablename__ = "compatibility_configuration_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["configuration_id", "owner_id"],
            [
                "compatibility_configurations.id",
                "compatibility_configurations.owner_id",
            ],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["owned_product_id", "owner_id"],
            ["owned_products.id", "owned_products.owner_id"],
            ondelete="CASCADE",
        ),
    )

    configuration_id: Mapped[UUID] = mapped_column(primary_key=True)
    owned_product_id: Mapped[UUID] = mapped_column(primary_key=True, index=True)
    owner_id: Mapped[UUID]
    placement: Mapped[dict] = mapped_column(JSONB)
