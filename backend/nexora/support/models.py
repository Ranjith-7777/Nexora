from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from nexora.db.base import Base, Created, Identified


class Ticket(Identified, Created, Base):
    __tablename__ = "support_tickets"
    __table_args__ = (
        CheckConstraint(
            "topic IN ('order', 'delivery', 'return', 'payment', 'product', "
            "'account', 'other')",
            name="topic",
        ),
        CheckConstraint("status IN ('open', 'answered', 'closed')", name="status"),
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    order_id: Mapped[UUID | None] = mapped_column(ForeignKey("orders.id"), index=True)
    topic: Mapped[str] = mapped_column(String(16))
    subject: Mapped[str] = mapped_column(String(160))
    status: Mapped[str] = mapped_column(String(16), server_default="open", index=True)
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now())


class TicketMessage(Identified, Created, Base):
    __tablename__ = "support_messages"
    __table_args__ = (
        CheckConstraint("author IN ('customer', 'seller', 'support')", name="author"),
    )

    ticket_id: Mapped[UUID] = mapped_column(
        ForeignKey("support_tickets.id", ondelete="CASCADE"), index=True
    )
    author: Mapped[str] = mapped_column(String(16))
    author_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    body: Mapped[str] = mapped_column(Text)
