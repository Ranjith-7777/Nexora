"""Seller figures, counted from orders. Cancelled and unpaid orders are excluded."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import Date, cast, func, select
from sqlalchemy.orm import Session

from nexora.catalog.inventory import reserved_quantity
from nexora.catalog.models import Inventory, Product, ProductVariant, SellerListing
from nexora.commerce.models import Order, OrderItem, Payment, Refund, ReturnRequest
from nexora.commerce.pricing import money

SOLD = ("confirmed", "shipped", "fulfilled")
LOW_STOCK = 3


def seller_products(db: Session, seller_id: UUID, limit: int) -> list[Product]:
    return list(
        db.scalars(
            select(Product)
            .where(
                Product.status == "approved",
                Product.id.in_(
                    select(ProductVariant.product_id)
                    .join(SellerListing, SellerListing.variant_id == ProductVariant.id)
                    .where(SellerListing.seller_id == seller_id, SellerListing.active)
                ),
            )
            .order_by(Product.name, Product.id)
            .limit(limit)
        )
    )


def seller_report(db: Session, seller_id: UUID, days: int) -> dict:
    since = datetime.now(UTC) - timedelta(days=days)
    scope = (
        Order.seller_id == seller_id,
        Order.created_at >= since,
        Order.status.in_(SOLD),
    )
    orders, takings = db.execute(
        select(
            func.count(Order.id.distinct()), func.coalesce(func.sum(Payment.amount), 0)
        )
        .outerjoin(
            Payment,
            (Payment.order_id == Order.id) & (Payment.status == "succeeded"),
        )
        .where(*scope)
    ).one()
    refunded = db.scalar(
        select(func.coalesce(func.sum(Refund.amount), 0))
        .join(ReturnRequest, Refund.return_id == ReturnRequest.id)
        .join(Order, ReturnRequest.order_id == Order.id)
        .where(*scope)
    )
    day = cast(func.timezone("Asia/Kolkata", Order.created_at), Date)
    daily = db.execute(
        select(day, func.count(Order.id), func.sum(Payment.amount))
        .join(Payment, Payment.order_id == Order.id)
        .where(*scope, Payment.status == "succeeded")
        .group_by(day)
        .order_by(day)
    ).all()
    units = func.sum(OrderItem.quantity)
    top = db.execute(
        select(
            OrderItem.product_name,
            units,
            func.sum(OrderItem.quantity * OrderItem.unit_price),
        )
        .join(Order, OrderItem.order_id == Order.id)
        .where(*scope)
        .group_by(OrderItem.product_name)
        .order_by(units.desc(), OrderItem.product_name)
        .limit(5)
    ).all()
    available = Inventory.on_hand - reserved_quantity(SellerListing.id)
    low = db.execute(
        select(Product.name, ProductVariant.sku, available)
        .join(ProductVariant, ProductVariant.product_id == Product.id)
        .join(SellerListing, SellerListing.variant_id == ProductVariant.id)
        .join(Inventory, Inventory.listing_id == SellerListing.id)
        .where(
            SellerListing.seller_id == seller_id,
            SellerListing.active,
            available <= LOW_STOCK,
        )
        .order_by(available, Product.name)
        .limit(20)
    ).all()
    waiting = dict(
        db.execute(
            select(Order.status, func.count())
            .where(Order.seller_id == seller_id)
            .group_by(Order.status)
        ).all()
    )
    return {
        "days": days,
        "orders": orders,
        "units": db.scalar(
            select(func.coalesce(units, 0))
            .join(Order, OrderItem.order_id == Order.id)
            .where(*scope)
        ),
        "takings": money(takings),
        "refunded": money(refunded),
        "net": money(takings - refunded),
        "daily": [
            {"date": date, "orders": count, "takings": money(amount)}
            for date, count, amount in daily
        ],
        "top_products": [
            {"name": name, "units": count, "sales": money(amount)}
            for name, count, amount in top
        ],
        "low_stock": [
            {"name": name, "sku": sku, "available": count} for name, sku, count in low
        ],
        "to_ship": waiting.get("confirmed", 0),
        "in_transit": waiting.get("shipped", 0),
        "open_returns": db.scalar(
            select(func.count(ReturnRequest.id))
            .join(Order, ReturnRequest.order_id == Order.id)
            .where(
                Order.seller_id == seller_id,
                ReturnRequest.status.in_(["requested", "approved", "received"]),
            )
        ),
        "simulated": True,
    }
