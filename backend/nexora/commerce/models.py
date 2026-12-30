from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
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


class SavedLine(Identified, Created, Base):
    """A cart line the shopper set aside. It never counts toward the total."""

    __tablename__ = "cart_saved_lines"
    __table_args__ = (
        UniqueConstraint("cart_id", "listing_id"),
        CheckConstraint("quantity > 0", name="positive_quantity"),
    )

    cart_id: Mapped[UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"))
    listing_id: Mapped[UUID] = mapped_column(
        ForeignKey("seller_listings.id"), index=True
    )
    quantity: Mapped[int]


class SellerPolicy(Base):
    """Terms the seller publishes. An empty field means "not stated"."""

    __tablename__ = "seller_policies"
    __table_args__ = (
        CheckConstraint("return_days BETWEEN 0 AND 90", name="return_days"),
        CheckConstraint(
            "(express_fee IS NULL) = (express_days IS NULL)", name="express_complete"
        ),
        CheckConstraint(
            "express_fee >= 0 AND express_fee <> 'NaN'::numeric", name="express_fee"
        ),
        CheckConstraint("express_days BETWEEN 1 AND 30", name="express_days"),
    )

    seller_id: Mapped[UUID] = mapped_column(
        ForeignKey("seller_profiles.id", ondelete="CASCADE"), primary_key=True
    )
    return_days: Mapped[int | None]
    express_fee: Mapped[Decimal | None] = mapped_column(MONEY)
    express_days: Mapped[int | None]
    pin_prefixes: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))
    warranty: Mapped[str | None] = mapped_column(String(300))
    support_note: Mapped[str | None] = mapped_column(String(300))


class Promotion(Identified, Created, Base):
    __tablename__ = "promotions"
    __table_args__ = (
        CheckConstraint("code ~ '^[A-Z0-9]{3,24}$'", name="code"),
        CheckConstraint(
            "(percent IS NULL) <> (amount IS NULL)", name="one_discount_kind"
        ),
        CheckConstraint("percent BETWEEN 1 AND 90", name="percent"),
        CheckConstraint("amount > 0 AND amount <> 'NaN'::numeric", name="amount"),
        CheckConstraint("minimum_subtotal >= 0", name="minimum_subtotal"),
        CheckConstraint("ends_at > starts_at", name="window"),
        CheckConstraint("max_redemptions > 0", name="max_redemptions"),
        CheckConstraint("per_customer > 0", name="per_customer"),
    )

    code: Mapped[str] = mapped_column(String(24), unique=True)
    description: Mapped[str] = mapped_column(String(200))
    percent: Mapped[int | None]
    amount: Mapped[Decimal | None] = mapped_column(MONEY)
    minimum_subtotal: Mapped[Decimal] = mapped_column(MONEY, server_default="0")
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    max_redemptions: Mapped[int | None]
    per_customer: Mapped[int] = mapped_column(server_default="1")
    active: Mapped[bool] = mapped_column(server_default="true")
    created_by: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )


class PromotionRedemption(Identified, Created, Base):
    __tablename__ = "promotion_redemptions"

    promotion_id: Mapped[UUID] = mapped_column(ForeignKey("promotions.id"), index=True)
    checkout_id: Mapped[UUID] = mapped_column(ForeignKey("checkouts.id"), unique=True)
    buyer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    discount: Mapped[Decimal] = mapped_column(MONEY)


class CheckoutHold(Base):
    """Stock held while a payment result is outstanding."""

    __tablename__ = "checkout_holds"

    checkout_id: Mapped[UUID] = mapped_column(
        ForeignKey("checkouts.id", ondelete="CASCADE"), primary_key=True
    )
    reservation_id: Mapped[UUID] = mapped_column(
        ForeignKey("inventory_reservations.id"), primary_key=True
    )


class Checkout(Identified, Created, Base):
    __tablename__ = "checkouts"
    __table_args__ = (
        UniqueConstraint("buyer_id", "idempotency_key"),
        CheckConstraint(
            "status IN ('pending', 'succeeded', 'declined', 'cancelled')",
            name="status",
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
        CheckConstraint(
            "discount >= 0 AND discount <> 'NaN'::numeric", name="discount"
        ),
        CheckConstraint(
            "delivery_charge >= 0 AND delivery_charge <> 'NaN'::numeric",
            name="delivery_charge",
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
    delivery_option: Mapped[str] = mapped_column(String(16), server_default="standard")
    delivery_charge: Mapped[Decimal] = mapped_column(MONEY, server_default="0")
    discount: Mapped[Decimal] = mapped_column(MONEY, server_default="0")
    # The seller's return window when the order was placed.
    return_days: Mapped[int | None]


class OrderEvent(Identified, Created, Base):
    __tablename__ = "order_events"
    __table_args__ = (Index("ix_order_events_order_created", "order_id", "created_at"),)

    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(40))
    actor: Mapped[str] = mapped_column(String(16))
    note: Mapped[str | None] = mapped_column(String(300))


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


class ReturnRequest(Identified, Created, Base):
    __tablename__ = "return_requests"
    __table_args__ = (
        CheckConstraint("kind IN ('return', 'replacement')", name="kind"),
        CheckConstraint(
            "status IN ('requested', 'approved', 'rejected', 'cancelled', "
            "'received', 'refunded', 'replaced')",
            name="status",
        ),
        CheckConstraint("quantity > 0", name="positive_quantity"),
        CheckConstraint(
            "refund_amount >= 0 AND refund_amount <> 'NaN'::numeric",
            name="refund_amount",
        ),
    )

    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id"), index=True)
    order_item_id: Mapped[UUID] = mapped_column(
        ForeignKey("order_items.id"), index=True
    )
    kind: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), server_default="requested")
    quantity: Mapped[int]
    reason: Mapped[str] = mapped_column(String(40))
    details: Mapped[str | None] = mapped_column(Text)
    resolution: Mapped[str | None] = mapped_column(String(300))
    refund_amount: Mapped[Decimal] = mapped_column(MONEY)


class Refund(Identified, Created, Base):
    """A refund the simulated provider confirmed."""

    __tablename__ = "refunds"
    __table_args__ = (
        CheckConstraint("amount >= 0 AND amount <> 'NaN'::numeric", name="amount"),
        CheckConstraint("provider = 'simulated'", name="simulated_provider"),
    )

    payment_id: Mapped[UUID] = mapped_column(ForeignKey("payments.id"), index=True)
    return_id: Mapped[UUID] = mapped_column(
        ForeignKey("return_requests.id"), unique=True
    )
    amount: Mapped[Decimal] = mapped_column(MONEY)
    provider: Mapped[str] = mapped_column(String(32), server_default="simulated")
    reference: Mapped[str] = mapped_column(String(120), unique=True)
