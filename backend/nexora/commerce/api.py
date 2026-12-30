from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import and_, func, select, true
from sqlalchemy.dialects.postgresql import insert

from nexora.catalog import service as catalog
from nexora.catalog.api import ApprovedSeller
from nexora.commerce import pricing, reports, returns, service
from nexora.commerce.models import (
    Order,
    Promotion,
    PromotionRedemption,
    ReturnRequest,
    SellerPolicy,
)
from nexora.commerce.schemas import (
    CheckoutInput,
    DeliveryOption,
    GuestCart,
    OrderAction,
    PaymentResult,
    PolicyInput,
    PromotionInput,
    PromotionState,
    Quantity,
    ReturnAction,
    ReturnInput,
)
from nexora.db.session import DatabaseSession
from nexora.identity.api import (
    Admin,
    CurrentUser,
    Seller,
    protect_browser_requests,
)
from nexora.identity.models import SellerProfile
from nexora.identity.service import audit

router = APIRouter(prefix="/api/v1", dependencies=[Depends(protect_browser_requests)])
Page = Annotated[int, Query(ge=1, le=10000)]


@router.get("/cart")
def cart(
    db: DatabaseSession,
    user: CurrentUser,
    delivery: DeliveryOption = "standard",
    promo_code: Annotated[str | None, Query(max_length=24)] = None,
    pin: Annotated[str | None, Query(pattern="^[1-9][0-9]{5}$")] = None,
    only: Annotated[list[UUID] | None, Query(max_length=60)] = None,
):
    return service.cart_view(
        db,
        user.id,
        only=only,
        delivery=delivery,
        promo_code=promo_code.strip().upper() if promo_code else None,
        pin=pin,
    )


@router.post("/cart/quote")
def guest_cart(data: GuestCart, db: DatabaseSession):
    """Price a cart kept in the browser. Nothing is stored or reserved."""
    view = pricing.price(
        db,
        {line.listing_id: line.quantity for line in data.items},
        delivery=data.delivery,
        promo_code=data.promo_code,
        pin=data.pin,
    )
    return {**view, "saved": []}


@router.put("/cart/items/{listing_id}")
def set_item(listing_id: UUID, data: Quantity, db: DatabaseSession, user: CurrentUser):
    return service.set_quantity(db, user.id, listing_id, data.quantity)


@router.post("/cart/items/{listing_id}")
def add_item(listing_id: UUID, data: Quantity, db: DatabaseSession, user: CurrentUser):
    return service.add_item(db, user.id, listing_id, data.quantity)


@router.delete("/cart/items/{listing_id}")
def remove_item(listing_id: UUID, db: DatabaseSession, user: CurrentUser):
    return service.remove_item(db, user.id, listing_id)


@router.post("/cart/items/{listing_id}/save")
def save_for_later(listing_id: UUID, db: DatabaseSession, user: CurrentUser):
    return service.save_for_later(db, user.id, listing_id)


@router.delete("/cart/saved/{listing_id}")
def remove_saved(listing_id: UUID, db: DatabaseSession, user: CurrentUser):
    return service.remove_saved(db, user.id, listing_id)


@router.post("/checkout/{checkout_id}/payment-result")
def payment_result(
    checkout_id: UUID, data: PaymentResult, db: DatabaseSession, user: CurrentUser
):
    """Deliver the simulated provider's late answer. Repeats are ignored."""
    return service.settle_payment(
        db, user.id, checkout_id, succeeded=data.result == "success"
    )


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
    return service.transition(
        db, order, OrderAction(action="cancel"), user.id, role="customer"
    )


@router.post("/orders/{order_id}/reorder")
def customer_reorder(order_id: UUID, db: DatabaseSession, user: CurrentUser):
    return service.reorder(
        db, user.id, service.find_order(db, order_id, buyer_id=user.id)
    )


@router.post("/orders/{order_id}/returns", status_code=201)
def request_return(
    order_id: UUID, data: ReturnInput, db: DatabaseSession, user: CurrentUser
):
    order = service.find_order(db, order_id, buyer_id=user.id, lock=True)
    return returns.request_return(db, order, data)


@router.post("/orders/{order_id}/returns/{return_id}/withdraw")
def withdraw_return(
    order_id: UUID, return_id: UUID, db: DatabaseSession, user: CurrentUser
):
    order = service.find_order(db, order_id, buyer_id=user.id, lock=True)
    return returns.withdraw(db, order, return_id)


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


@router.post("/seller/orders/{order_id}/returns/{return_id}")
def seller_return(
    order_id: UUID,
    return_id: UUID,
    data: ReturnAction,
    db: DatabaseSession,
    seller: ApprovedSeller,
    user: Seller,
):
    order = service.find_order(db, order_id, seller_id=seller.id, lock=True)
    return returns.act(db, order, return_id, data, user.id, "seller")


def policy_view(policy: SellerPolicy | None) -> dict:
    return {
        "return_days": policy.return_days if policy else None,
        "express_fee": pricing.money(policy.express_fee)
        if policy and policy.express_fee is not None
        else None,
        "express_days": policy.express_days if policy else None,
        "pin_prefixes": policy.pin_prefixes if policy else None,
        "warranty": policy.warranty if policy else None,
        "support_note": policy.support_note if policy else None,
    }


@router.get("/seller/policy")
def seller_policy(db: DatabaseSession, seller: ApprovedSeller):
    return policy_view(db.get(SellerPolicy, seller.id))


@router.put("/seller/policy")
def save_policy(
    data: PolicyInput, db: DatabaseSession, seller: ApprovedSeller, user: Seller
):
    values = {key: value or None for key, value in data.model_dump().items()}
    # Zero is a real answer for these two; empty text and lists are not.
    values["return_days"], values["express_fee"] = data.return_days, data.express_fee
    db.execute(
        insert(SellerPolicy)
        .values(seller_id=seller.id, **values)
        .on_conflict_do_update(index_elements=[SellerPolicy.seller_id], set_=values)
    )
    audit(db, "seller.policy_updated", user.id, seller.id)
    return policy_view(db.get(SellerPolicy, seller.id, populate_existing=True))


@router.get("/seller/reports")
def seller_report(
    db: DatabaseSession,
    seller: ApprovedSeller,
    days: Annotated[int, Query(ge=1, le=365)] = 30,
):
    return reports.seller_report(db, seller.id, days)


@router.get("/sellers/{seller_id}")
def public_seller(seller_id: UUID, db: DatabaseSession):
    seller = db.scalar(
        select(SellerProfile).where(
            SellerProfile.id == seller_id, SellerProfile.status == "approved"
        )
    )
    if seller is None:
        raise HTTPException(404, "Seller not found")
    return {
        "id": seller.id,
        "name": seller.business_name,
        "description": seller.description,
        "synthetic": seller.synthetic,
        "since": seller.approved_at,
        "policy": policy_view(db.get(SellerPolicy, seller.id)),
        "products": catalog.storefront_views(
            db, reports.seller_products(db, seller.id, 12)
        ),
    }


@router.get("/admin/orders")
def admin_orders(
    db: DatabaseSession,
    _admin: Admin,
    status: Literal["pending", "confirmed", "shipped", "cancelled", "fulfilled"]
    | None = None,
    open_returns: bool = False,
    page: Page = 1,
):
    predicate = Order.status == status if status else true()
    if open_returns:
        predicate = and_(
            predicate,
            Order.id.in_(
                select(ReturnRequest.order_id).where(
                    ReturnRequest.status.in_(["requested", "approved", "received"])
                )
            ),
        )
    return order_page(db, predicate, page)


@router.get("/admin/orders/{order_id}")
def admin_order(order_id: UUID, db: DatabaseSession, _admin: Admin):
    return service.order_views(db, [service.find_order(db, order_id)])[0]


@router.post("/admin/orders/{order_id}/cancel")
def admin_cancel(order_id: UUID, db: DatabaseSession, admin: Admin):
    order = service.find_order(db, order_id, lock=True)
    return service.transition(
        db, order, OrderAction(action="cancel"), admin.id, role="support"
    )


@router.post("/admin/orders/{order_id}/returns/{return_id}")
def admin_return(
    order_id: UUID,
    return_id: UUID,
    data: ReturnAction,
    db: DatabaseSession,
    admin: Admin,
):
    order = service.find_order(db, order_id, lock=True)
    return returns.act(db, order, return_id, data, admin.id, "support")


def promotion_view(promotion: Promotion, used: int) -> dict:
    return {
        "id": promotion.id,
        "code": promotion.code,
        "description": promotion.description,
        "percent": promotion.percent,
        "amount": pricing.money(promotion.amount)
        if promotion.amount is not None
        else None,
        "minimum_subtotal": pricing.money(promotion.minimum_subtotal),
        "starts_at": promotion.starts_at,
        "ends_at": promotion.ends_at,
        "max_redemptions": promotion.max_redemptions,
        "per_customer": promotion.per_customer,
        "active": promotion.active,
        "used": used,
    }


@router.get("/promotions")
def current_promotions(db: DatabaseSession):
    """Promotions a shopper can use today, for the storefront to show."""
    return [
        {
            key: promotion_view(row, 0)[key]
            for key in ("code", "description", "minimum_subtotal", "ends_at")
        }
        for row in db.scalars(
            select(Promotion)
            .where(
                Promotion.active,
                Promotion.starts_at <= func.now(),
                Promotion.ends_at > func.now(),
            )
            .order_by(Promotion.ends_at)
            .limit(6)
        )
    ]


@router.get("/admin/promotions")
def promotions(db: DatabaseSession, _admin: Admin):
    used = dict(
        db.execute(
            select(PromotionRedemption.promotion_id, func.count()).group_by(
                PromotionRedemption.promotion_id
            )
        ).all()
    )
    return [
        promotion_view(row, used.get(row.id, 0))
        for row in db.scalars(
            select(Promotion).order_by(Promotion.created_at.desc(), Promotion.id)
        )
    ]


@router.post("/admin/promotions", status_code=201)
def create_promotion(data: PromotionInput, db: DatabaseSession, admin: Admin):
    promotion = db.scalar(
        insert(Promotion)
        .values(created_by=admin.id, **data.model_dump())
        .on_conflict_do_nothing(index_elements=[Promotion.code])
        .returning(Promotion)
    )
    if promotion is None:
        raise HTTPException(409, "This code already exists")
    audit(db, "promotion.created", admin.id, promotion.id)
    return promotion_view(promotion, 0)


@router.put("/admin/promotions/{promotion_id}")
def switch_promotion(
    promotion_id: UUID, data: PromotionState, db: DatabaseSession, admin: Admin
):
    promotion = db.get(Promotion, promotion_id, with_for_update=True)
    if promotion is None:
        raise HTTPException(404, "Promotion not found")
    if promotion.active != data.active:
        promotion.active = data.active
        audit(
            db,
            "promotion.resumed" if data.active else "promotion.paused",
            admin.id,
            promotion.id,
        )
    used = db.scalar(
        select(func.count()).where(PromotionRedemption.promotion_id == promotion.id)
    )
    return promotion_view(promotion, used)
