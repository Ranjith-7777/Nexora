from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    LargeBinary,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexora.db.base import Base, Created, Identified

MONEY = Numeric(14, 2)
CURRENCY_CHECK = "currency ~ '^[A-Z]{3}$'"


class Category(Identified, Created, Base):
    __tablename__ = "categories"
    __table_args__ = (
        CheckConstraint("parent_id IS DISTINCT FROM id", name="not_own_parent"),
    )

    parent_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("categories.id"), index=True
    )
    slug: Mapped[str] = mapped_column(String(120), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    hidden: Mapped[bool] = mapped_column(server_default="false")


class Product(Identified, Created, Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected', 'archived')",
            name="review_status",
        ),
        Index(
            "ix_products_fts_gin",
            text(
                "to_tsvector('english'::regconfig, (name::text || ' '::text) || description)"
            ),
            postgresql_using="gin",
        ),
    )

    category_id: Mapped[UUID] = mapped_column(ForeignKey("categories.id"), index=True)
    slug: Mapped[str] = mapped_column(String(160), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text)
    owner_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("seller_profiles.id"), index=True
    )
    status: Mapped[str] = mapped_column(
        String(16), server_default="pending", index=True
    )
    synthetic: Mapped[bool] = mapped_column(server_default="false")
    manufacturer: Mapped[str | None] = mapped_column(String(120))
    model_name: Mapped[str | None] = mapped_column(String(120))


class ProductVariant(Identified, Created, Base):
    __tablename__ = "product_variants"

    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    sku: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    options: Mapped[dict] = mapped_column(JSONB, server_default="{}")


class ProductAttribute(Identified, Base):
    __tablename__ = "product_attributes"
    __table_args__ = (UniqueConstraint("product_id", "name"),)

    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(String(80))
    value: Mapped[str] = mapped_column(Text)


class ProductImage(Identified, Base):
    __tablename__ = "product_images"
    __table_args__ = (
        UniqueConstraint("product_id", "position"),
        CheckConstraint("position >= 0", name="nonnegative_position"),
    )

    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE")
    )
    url: Mapped[str] = mapped_column(Text)
    alt_text: Mapped[str] = mapped_column(String(160))
    position: Mapped[int]
    content: Mapped[bytes | None] = mapped_column(LargeBinary)


class SellerListing(Identified, Created, Base):
    __tablename__ = "seller_listings"
    __table_args__ = (
        UniqueConstraint("seller_id", "variant_id"),
        UniqueConstraint("id", "seller_id"),
        CheckConstraint(
            "unit_price >= 0 AND unit_price <> 'NaN'::numeric", name="price"
        ),
        CheckConstraint(CURRENCY_CHECK, name="currency"),
        CheckConstraint("delivery_days BETWEEN 1 AND 60", name="delivery_days"),
    )

    seller_id: Mapped[UUID] = mapped_column(ForeignKey("seller_profiles.id"))
    variant_id: Mapped[UUID] = mapped_column(
        ForeignKey("product_variants.id"), index=True
    )
    unit_price: Mapped[Decimal] = mapped_column(MONEY)
    currency: Mapped[str] = mapped_column(String(3))
    active: Mapped[bool] = mapped_column(server_default="false")
    delivery_days: Mapped[int] = mapped_column(server_default="5")


class PriceSnapshot(Identified, Created, Base):
    """A seller's price at the moment it was set. Rows are never edited."""

    __tablename__ = "price_snapshots"
    __table_args__ = (
        CheckConstraint(
            "unit_price >= 0 AND unit_price <> 'NaN'::numeric", name="price"
        ),
        Index("ix_price_snapshots_listing_created", "listing_id", "created_at"),
    )

    listing_id: Mapped[UUID] = mapped_column(
        ForeignKey("seller_listings.id", ondelete="CASCADE")
    )
    unit_price: Mapped[Decimal] = mapped_column(MONEY)


class Inventory(Base):
    __tablename__ = "inventory"
    __table_args__ = (CheckConstraint("on_hand >= 0", name="nonnegative_stock"),)

    listing_id: Mapped[UUID] = mapped_column(
        ForeignKey("seller_listings.id"), primary_key=True
    )
    on_hand: Mapped[int] = mapped_column(server_default="0")


class InventoryReservation(Identified, Created, Base):
    __tablename__ = "inventory_reservations"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="positive_quantity"),
        CheckConstraint("expires_at > created_at", name="expiry"),
        CheckConstraint(
            "state IN ('active', 'released', 'consumed', 'expired')", name="state"
        ),
    )

    listing_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory.listing_id"), index=True
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    quantity: Mapped[int]
    state: Mapped[str] = mapped_column(String(16), server_default="active")
    expires_at: Mapped[datetime] = mapped_column(index=True)
