from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select

from nexora.catalog.api import ApprovedSeller
from nexora.commerce import service
from nexora.commerce.models import Order
from nexora.commerce.schemas import CheckoutInput, OrderAction, Quantity
from nexora.db.session import DatabaseSession
from nexora.identity.api import CurrentUser, Seller, protect_browser_requests

router = APIRouter(prefix="/api/v1", dependencies=[Depends(protect_browser_requests)])
Page = Annotated[int, Query(ge=1, le=10000)]


@router.get("/cart")
def cart(db: DatabaseSession, user: CurrentUser):
    return service.cart_view(db, user.id)


@router.put("/cart/items/{listing_id}")
def set_item(listing_id: UUID, data: Quantity, db: DatabaseSession, user: CurrentUser):
    return service.set_quantity(db, user.id, listing_id, data.quantity)


@router.delete("/cart/items/{listing_id}")
def remove_item(listing_id: UUID, db: DatabaseSession, user: CurrentUser):
    return service.remove_item(db, user.id, listing_id)


@router.post("/checkout")
def checkout(
    data: CheckoutInput, request: Request, db: DatabaseSession, user: CurrentUser
):
    try:
        result = service.checkout_cart(db, user.id, data)
    except Exception:
        request.app.state.metrics.observe_checkout("failed")
        raise
    status = (
        str(result.get("status", "succeeded"))
        if isinstance(result, dict)
        else "succeeded"
    )
    request.app.state.metrics.observe_checkout(status)
    return result


def order_page(db, predicate, page):
    total = db.scalar(select(func.count()).select_from(Order).where(predicate))
    orders = list(
        db.scalars(
            select(Order)
            .where(predicate)
            .order_by(Order.created_at.desc(), Order.id)
            .offset((page - 1) * 20)
            .limit(20)
        )
    )
    return {
        "items": service.order_views(db, orders),
        "size": 20,
        "page": page,
        "total": total,
    }


@router.get("/orders")
def customer_orders(db: DatabaseSession, user: CurrentUser, page: Page = 1):
    return order_page(db, Order.buyer_id == user.id, page)


@router.get("/orders/{order_id}")
def customer_order(order_id: UUID, db: DatabaseSession, user: CurrentUser):
    order = service.find_order(db, order_id, buyer_id=user.id)
    return service.order_views(db, [order])[0]


@router.post("/orders/{order_id}/cancel")
def customer_cancel(order_id: UUID, db: DatabaseSession, user: CurrentUser):
    order = service.find_order(db, order_id, buyer_id=user.id, lock=True)
    return service.transition(db, order, OrderAction(action="cancel"), user.id)


@router.get("/seller/orders")
def seller_orders(db: DatabaseSession, seller: ApprovedSeller, page: Page = 1):
    return order_page(db, Order.seller_id == seller.id, page)


@router.get("/seller/orders/{order_id}")
def seller_order(order_id: UUID, db: DatabaseSession, seller: ApprovedSeller):
    order = service.find_order(db, order_id, seller_id=seller.id)
    return service.order_views(db, [order])[0]


@router.post("/seller/orders/{order_id}/transition")
def seller_transition(
    order_id: UUID,
    data: OrderAction,
    db: DatabaseSession,
    seller: ApprovedSeller,
    user: Seller,
):
    order = service.find_order(db, order_id, seller_id=seller.id, lock=True)
    return service.transition(db, order, data, user.id)
