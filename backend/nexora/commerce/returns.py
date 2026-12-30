"""Returns and replacements for delivered orders."""

from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from nexora.catalog.inventory import (
    lock_listings,
    reserve_stock,
    settle_reservations,
)
from nexora.commerce import service
from nexora.commerce.models import (
    Order,
    OrderEvent,
    OrderItem,
    Payment,
    Refund,
    ReturnRequest,
    Shipment,
)
from nexora.commerce.pricing import CENT
from nexora.commerce.schemas import ReturnAction, ReturnInput
from nexora.identity.service import audit

STEPS = {
    ("requested", "approve"): "approved",
    ("requested", "reject"): "rejected",
    ("approved", "receive"): "received",
    ("received", "refund"): "refunded",
    ("received", "replace"): "replaced",
}
SETTLED_BY = {"refund": "return", "replace": "replacement"}


def refund_value(db: Session, order: Order, item: OrderItem, quantity: int) -> Decimal:
    """What the customer paid for these units, after the order's discount."""
    goods = db.scalar(
        select(func.sum(OrderItem.unit_price * OrderItem.quantity)).where(
            OrderItem.order_id == order.id
        )
    )
    value = item.unit_price * quantity
    if goods and order.discount:
        value -= order.discount * value / goods
    return value.quantize(CENT, ROUND_HALF_UP)


def request_return(db: Session, order: Order, data: ReturnInput) -> dict:
    if order.status != "fulfilled":
        raise HTTPException(409, "Only delivered orders can be returned")
    if not order.return_days:
        raise HTTPException(
            409, "This seller did not offer returns when you placed the order"
        )
    delivered = db.scalar(
        select(func.max(OrderEvent.created_at)).where(
            OrderEvent.order_id == order.id, OrderEvent.kind == "delivered"
        )
    )
    if delivered is None:
        raise HTTPException(409, "The delivery date is unknown. Contact support.")
    if datetime.now(UTC) > delivered + timedelta(days=order.return_days):
        raise HTTPException(
            409, f"The {order.return_days}-day return window has closed"
        )
    item = db.scalar(
        select(OrderItem).where(
            OrderItem.id == data.order_item_id, OrderItem.order_id == order.id
        )
    )
    if item is None:
        raise HTTPException(404, "Order item not found")
    claimed = db.scalar(
        select(func.coalesce(func.sum(ReturnRequest.quantity), 0)).where(
            ReturnRequest.order_item_id == item.id,
            ReturnRequest.status.not_in(["rejected", "cancelled"]),
        )
    )
    if claimed + data.quantity > item.quantity:
        raise HTTPException(
            409, f"{item.quantity - claimed} of this item can still be returned"
        )
    request = ReturnRequest(
        order_id=order.id,
        order_item_id=item.id,
        kind=data.kind,
        quantity=data.quantity,
        reason=data.reason,
        details=data.details or None,
        refund_amount=refund_value(db, order, item, data.quantity)
        if data.kind == "return"
        else Decimal(0),
    )
    db.add(request)
    db.flush()
    service.record(
        db,
        order.id,
        f"{data.kind}_requested",
        "customer",
        f"{data.quantity} × {item.product_name}",
    )
    audit(db, "return.requested", order.buyer_id, request.id)
    db.flush()
    return service.order_views(db, [order])[0]


def find_return(db: Session, order: Order, return_id: UUID) -> ReturnRequest:
    request = db.scalar(
        select(ReturnRequest)
        .where(ReturnRequest.id == return_id, ReturnRequest.order_id == order.id)
        .with_for_update()
    )
    if request is None:
        raise HTTPException(404, "Return request not found")
    return request


def withdraw(db: Session, order: Order, return_id: UUID) -> dict:
    request = find_return(db, order, return_id)
    if request.status != "requested":
        raise HTTPException(409, "The seller has already answered this request")
    request.status = "cancelled"
    service.record(db, order.id, "return_withdrawn", "customer")
    db.flush()
    return service.order_views(db, [order])[0]


def act(
    db: Session,
    order: Order,
    return_id: UUID,
    data: ReturnAction,
    actor: UUID,
    role: str,
) -> dict:
    request = find_return(db, order, return_id)
    target = STEPS.get((request.status, data.action))
    if target is None or SETTLED_BY.get(data.action, request.kind) != request.kind:
        raise HTTPException(409, "This return cannot take that step now")
    item = db.get(OrderItem, request.order_item_id)
    note = data.note or None
    if data.action == "receive" and data.restock:
        service.restock(db, {item.listing_id: request.quantity})
    elif data.action == "refund":
        payment = db.scalar(
            select(Payment)
            .where(Payment.order_id == order.id, Payment.status == "succeeded")
            .with_for_update()
        )
        if payment is None:
            raise HTTPException(409, "No captured payment is available to refund")
        returned = db.scalar(
            select(func.coalesce(func.sum(Refund.amount), 0)).where(
                Refund.payment_id == payment.id
            )
        )
        if returned + request.refund_amount > payment.amount:
            raise HTTPException(409, "The refund is larger than what is left to refund")
        reference = f"SIM-REFUND-{request.id}"
        db.add(
            Refund(
                payment_id=payment.id,
                return_id=request.id,
                amount=request.refund_amount,
                reference=reference,
            )
        )
        note = f"₹{request.refund_amount:,.2f} · {reference}"
    elif data.action == "replace":
        lock_listings(db, [item.listing_id])
        settle_reservations(
            db,
            reserve_stock(db, order.buyer_id, {item.listing_id: request.quantity}),
            consume=True,
        )
        try:
            with db.begin_nested():
                db.add(
                    Shipment(
                        order_id=order.id,
                        carrier=data.carrier,
                        tracking_number=data.tracking_number,
                        status="shipped",
                    )
                )
                db.flush()
        except IntegrityError:
            raise HTTPException(
                409, "This carrier tracking number is already in use"
            ) from None
        note = f"{data.carrier} · {data.tracking_number}"
    request.status = target
    if data.note:
        request.resolution = data.note
    service.record(db, order.id, f"{request.kind}_{target}", role, note)
    audit(db, f"return.{target}", actor, request.id)
    from nexora.engagement.service import notify

    notify(
        db,
        order.buyer_id,
        "orders",
        f"Your {request.kind} request is {target}",
        note or f"Order {str(order.id)[:8].upper()}",
        f"/orders/{order.id}",
    )
    db.flush()
    return service.order_views(db, [order])[0]
