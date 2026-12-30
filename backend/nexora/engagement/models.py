from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from nexora.catalog.models import MONEY
from nexora.db.base import Base, Created, Identified


class SavedList(Identified, Created, Base):
    __tablename__ = "saved_lists"
    __table_args__ = (
        UniqueConstraint("user_id", "name"),
        CheckConstraint("kind IN ('list', 'setup')", name="kind"),
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(8), server_default="list")


class SavedItem(Identified, Created, Base):
    __tablename__ = "saved_items"
    __table_args__ = (
        UniqueConstraint("list_id", "product_id"),
        CheckConstraint("quantity > 0", name="positive_quantity"),
    )

    list_id: Mapped[UUID] = mapped_column(
        ForeignKey("saved_lists.id", ondelete="CASCADE")
    )
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    quantity: Mapped[int] = mapped_column(server_default="1")


class RecentView(Base):
    __tablename__ = "recent_views"
    __table_args__ = (Index("ix_recent_views_user_viewed", "user_id", "viewed_at"),)

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), primary_key=True
    )
    viewed_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ProductAlert(Identified, Created, Base):
    """One request to hear about a price or a restock. It fires once."""

    __tablename__ = "product_alerts"
    __table_args__ = (
        UniqueConstraint("user_id", "product_id", "kind"),
        CheckConstraint("kind IN ('price', 'stock')", name="kind"),
        CheckConstraint("(kind = 'price') = (target IS NOT NULL)", name="target"),
    )

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(String(8))
    target: Mapped[Decimal | None] = mapped_column(MONEY)
    triggered_at: Mapped[datetime | None]


class Notification(Identified, Created, Base):
    __tablename__ = "notifications"
    __table_args__ = (Index("ix_notifications_user_created", "user_id", "created_at"),)

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str] = mapped_column(String(400))
    link: Mapped[str | None] = mapped_column(String(200))
    read_at: Mapped[datetime | None]


class NotificationPreference(Base):
    __tablename__ = "notification_preferences"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    orders: Mapped[bool] = mapped_column(server_default="true")
    alerts: Mapped[bool] = mapped_column(server_default="true")
    support: Mapped[bool] = mapped_column(server_default="true")


class ProductReview(Identified, Created, Base):
    __tablename__ = "product_reviews"
    __table_args__ = (
        UniqueConstraint("product_id", "user_id"),
        CheckConstraint("rating BETWEEN 1 AND 5", name="rating"),
        CheckConstraint("status IN ('published', 'hidden')", name="status"),
    )

    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE")
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    order_item_id: Mapped[UUID] = mapped_column(
        ForeignKey("order_items.id"), index=True
    )
    rating: Mapped[int]
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), server_default="published")
