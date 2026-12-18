from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexora.catalog.models import CURRENCY_CHECK, MONEY
from nexora.db.base import Base, Created, Identified


class Cart(Identified, Created, Base):
    __tablename__ = "carts"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True
    )


class CartItem(Identified, Created, Base):
    __tablename__ = "cart_items"
    __table_args__ = (
        UniqueConstraint("cart_id", "listing_id"),
        CheckConstraint("quantity > 0", name="positive_quantity"),
    )

    cart_id: Mapped[UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"))
    listing_id: Mapped[UUID] = mapped_column(
        ForeignKey("seller_listings.id"), index=True
    )
    quantity: Mapped[int]


class Checkout(Identified, Created, Base):
    __tablename__ = "checkouts"
    __table_args__ = (
        UniqueConstraint("buyer_id", "idempotency_key"),
        CheckConstraint(
            "status IN ('pending', 'succeeded', 'declined')", name="status"
        ),
    )

    buyer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    idempotency_key: Mapped[UUID]
    request_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), server_default="pending")


class Order(Identified, Created, Base):
    __tablename__ = "orders"
    __table_args__ = (
        UniqueConstraint(
            "id", "seller_id", "currency", name="uq_orders_id_seller_currency"
        ),
        UniqueConstraint("id", "currency", name="uq_orders_id_currency"),
        CheckConstraint(CURRENCY_CHECK, name="currency"),
        CheckConstraint(
            "status IN ('pending', 'confirmed', 'shipped', 'cancelled', 'fulfilled')",
            name="status",
        ),
    )

    buyer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    seller_id: Mapped[UUID] = mapped_column(
        ForeignKey("seller_profiles.id"), index=True
    )
    status: Mapped[str] = mapped_column(String(16), server_default="pending")
    currency: Mapped[str] = mapped_column(String(3))
    shipping_address: Mapped[dict] = mapped_column(JSONB)
    checkout_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("checkouts.id"), index=True
    )
    delivery_days: Mapped[int | None]


class OrderItem(Identified, Base):
    __tablename__ = "order_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["order_id", "seller_id", "currency"],
            ["orders.id", "orders.seller_id", "orders.currency"],
        ),
        ForeignKeyConstraint(
            ["listing_id", "seller_id"],
            ["seller_listings.id", "seller_listings.seller_id"],
        ),
        CheckConstraint("quantity > 0", name="positive_quantity"),
        CheckConstraint(
            "unit_price >= 0 AND unit_price <> 'NaN'::numeric", name="price"
        ),
    )

    order_id: Mapped[UUID] = mapped_column(index=True)
    listing_id: Mapped[UUID] = mapped_column(index=True)
    seller_id: Mapped[UUID]
    product_name: Mapped[str] = mapped_column(String(160))
    variant_sku: Mapped[str] = mapped_column(String(80))
    quantity: Mapped[int]
    unit_price: Mapped[Decimal] = mapped_column(MONEY)
    currency: Mapped[str] = mapped_column(String(3))


class Payment(Identified, Created, Base):
    __tablename__ = "payments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["order_id", "currency"], ["orders.id", "orders.currency"]
        ),
        CheckConstraint("amount >= 0 AND amount <> 'NaN'::numeric", name="amount"),
        CheckConstraint(
            "status IN ('pending', 'succeeded', 'failed', 'reversed')", name="status"
        ),
        CheckConstraint("provider = 'simulated'", name="simulated_provider"),
    )

    order_id: Mapped[UUID] = mapped_column(index=True)
    reference: Mapped[str] = mapped_column(String(120), unique=True)
    provider: Mapped[str] = mapped_column(String(32), server_default="simulated")
    status: Mapped[str] = mapped_column(String(16), server_default="pending")
    amount: Mapped[Decimal] = mapped_column(MONEY)
    currency: Mapped[str] = mapped_column(String(3))


class Shipment(Identified, Created, Base):
    __tablename__ = "shipments"
    __table_args__ = (
        UniqueConstraint("carrier", "tracking_number"),
        CheckConstraint(
            "status IN ('pending', 'shipped', 'delivered', 'cancelled')", name="status"
        ),
    )

    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id"), index=True)
    carrier: Mapped[str | None] = mapped_column(String(80))
    tracking_number: Mapped[str | None] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(16), server_default="pending")
