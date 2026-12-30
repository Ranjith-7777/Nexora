from collections import defaultdict
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexora.commerce.models import Order
from nexora.engagement.service import notify
from nexora.identity.models import User
from nexora.support.models import Ticket, TicketMessage


def views(db: Session, tickets: list[Ticket], *, staff: bool = False) -> list[dict]:
    messages = defaultdict(list)
    for message in db.scalars(
        select(TicketMessage)
        .where(TicketMessage.ticket_id.in_([ticket.id for ticket in tickets]))
        .order_by(TicketMessage.created_at, TicketMessage.id)
    ):
        messages[message.ticket_id].append(
            {
                "id": message.id,
                "author": message.author,
                "body": message.body,
                "created_at": message.created_at,
            }
        )
    names = (
        dict(
            db.execute(
                select(User.id, User.display_name).where(
                    User.id.in_([ticket.user_id for ticket in tickets])
                )
            ).all()
        )
        if staff
        else {}
    )
    return [
        {
            "id": ticket.id,
            "topic": ticket.topic,
            "subject": ticket.subject,
            "status": ticket.status,
            "order_id": ticket.order_id,
            "created_at": ticket.created_at,
            "updated_at": ticket.updated_at,
            "messages": messages[ticket.id],
            **({"customer": names.get(ticket.user_id)} if staff else {}),
        }
        for ticket in tickets
    ]


def page(db: Session, predicate, number: int, *, staff=False) -> dict:
    return {
        "items": views(
            db,
            list(
                db.scalars(
                    select(Ticket)
                    .where(predicate)
                    .order_by(Ticket.updated_at.desc(), Ticket.id)
                    .offset((number - 1) * 20)
                    .limit(20)
                )
            ),
            staff=staff,
        ),
        "total": db.scalar(select(func.count()).select_from(Ticket).where(predicate)),
        "page": number,
        "size": 20,
    }


def open_ticket(db: Session, user_id: UUID, data) -> Ticket:
    if data.order_id is not None and not db.scalar(
        select(Order.id).where(Order.id == data.order_id, Order.buyer_id == user_id)
    ):
        raise HTTPException(404, "Order not found")
    ticket = Ticket(
        user_id=user_id,
        order_id=data.order_id,
        topic=data.topic,
        subject=data.subject,
    )
    db.add(ticket)
    db.flush()
    db.add(
        TicketMessage(
            ticket_id=ticket.id, author="customer", author_id=user_id, body=data.message
        )
    )
    db.flush()
    return ticket


def find(db: Session, ticket_id: UUID, predicate) -> Ticket:
    ticket = db.scalar(
        select(Ticket).where(Ticket.id == ticket_id, predicate).with_for_update()
    )
    if ticket is None:
        raise HTTPException(404, "Support request not found")
    return ticket


def reply(db: Session, ticket: Ticket, author: str, author_id: UUID, body: str) -> None:
    if ticket.status == "closed" and author != "customer":
        raise HTTPException(409, "This request is closed")
    db.add(
        TicketMessage(
            ticket_id=ticket.id, author=author, author_id=author_id, body=body
        )
    )
    # A customer reply reopens the request; a reply to them answers it.
    ticket.status = "open" if author == "customer" else "answered"
    ticket.updated_at = func.clock_timestamp()
    if author != "customer":
        notify(
            db,
            ticket.user_id,
            "support",
            f"New reply: {ticket.subject}",
            body[:400],
            f"/support/{ticket.id}",
        )
    db.flush()
    db.refresh(ticket)


def close(db: Session, ticket: Ticket) -> None:
    ticket.status = "closed"
    ticket.updated_at = func.clock_timestamp()
    db.flush()
    db.refresh(ticket)
