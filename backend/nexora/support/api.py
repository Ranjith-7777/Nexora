from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import StringConstraints
from sqlalchemy import select, true

from nexora.catalog.api import ApprovedSeller
from nexora.commerce.models import Order
from nexora.db.session import DatabaseSession
from nexora.identity.api import Admin, CurrentUser, Seller, protect_browser_requests
from nexora.identity.schemas import Input
from nexora.identity.service import audit
from nexora.support import service
from nexora.support.models import Ticket

router = APIRouter(prefix="/api/v1", dependencies=[Depends(protect_browser_requests)])
Page = Annotated[int, Query(ge=1, le=10000)]
Message = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=3000)
]


class TicketInput(Input):
    topic: Literal[
        "order", "delivery", "return", "payment", "product", "account", "other"
    ]
    subject: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)
    ]
    message: Message
    order_id: UUID | None = None


class ReplyInput(Input):
    message: Message


@router.get("/support/tickets")
def my_tickets(db: DatabaseSession, user: CurrentUser, page: Page = 1):
    return service.page(db, Ticket.user_id == user.id, page)


@router.post("/support/tickets", status_code=201)
def open_ticket(
    data: TicketInput, request: Request, db: DatabaseSession, user: CurrentUser
):
    request.app.state.support_throttle.acquire(str(user.id))
    return service.views(db, [service.open_ticket(db, user.id, data)])[0]


@router.get("/support/tickets/{ticket_id}")
def my_ticket(ticket_id: UUID, db: DatabaseSession, user: CurrentUser):
    return service.views(db, [service.find(db, ticket_id, Ticket.user_id == user.id)])[
        0
    ]


@router.post("/support/tickets/{ticket_id}/replies")
def my_reply(
    ticket_id: UUID,
    data: ReplyInput,
    request: Request,
    db: DatabaseSession,
    user: CurrentUser,
):
    request.app.state.support_throttle.acquire(str(user.id))
    ticket = service.find(db, ticket_id, Ticket.user_id == user.id)
    service.reply(db, ticket, "customer", user.id, data.message)
    return service.views(db, [ticket])[0]


@router.post("/support/tickets/{ticket_id}/close")
def my_close(ticket_id: UUID, db: DatabaseSession, user: CurrentUser):
    ticket = service.find(db, ticket_id, Ticket.user_id == user.id)
    service.close(db, ticket)
    return service.views(db, [ticket])[0]


def about_orders_of(seller_id: UUID):
    return Ticket.order_id.in_(select(Order.id).where(Order.seller_id == seller_id))


@router.get("/seller/tickets")
def seller_tickets(db: DatabaseSession, seller: ApprovedSeller, page: Page = 1):
    return service.page(db, about_orders_of(seller.id), page, staff=True)


@router.post("/seller/tickets/{ticket_id}/replies")
def seller_reply(
    ticket_id: UUID,
    data: ReplyInput,
    db: DatabaseSession,
    seller: ApprovedSeller,
    user: Seller,
):
    ticket = service.find(db, ticket_id, about_orders_of(seller.id))
    service.reply(db, ticket, "seller", user.id, data.message)
    return service.views(db, [ticket], staff=True)[0]


@router.get("/admin/tickets")
def all_tickets(
    db: DatabaseSession,
    _admin: Admin,
    status: Literal["open", "answered", "closed"] | None = None,
    page: Page = 1,
):
    return service.page(
        db, Ticket.status == status if status else true(), page, staff=True
    )


@router.post("/admin/tickets/{ticket_id}/replies")
def support_reply(ticket_id: UUID, data: ReplyInput, db: DatabaseSession, admin: Admin):
    ticket = service.find(db, ticket_id, true())
    service.reply(db, ticket, "support", admin.id, data.message)
    audit(db, "support.replied", admin.id, ticket.id)
    return service.views(db, [ticket], staff=True)[0]


@router.post("/admin/tickets/{ticket_id}/close")
def support_close(ticket_id: UUID, db: DatabaseSession, admin: Admin):
    ticket = service.find(db, ticket_id, true())
    service.close(db, ticket)
    audit(db, "support.closed", admin.id, ticket.id)
    return service.views(db, [ticket], staff=True)[0]
