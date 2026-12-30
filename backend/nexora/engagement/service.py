from collections import defaultdict
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from nexora.catalog import service as catalog
from nexora.catalog.models import Product, ProductVariant, SellerListing
from nexora.commerce.models import Order, OrderItem
from nexora.engagement.models import (
    Notification,
    NotificationPreference,
    ProductAlert,
    ProductReview,
    RecentView,
    SavedItem,
    SavedList,
)
from nexora.engagement.schemas import (
    AlertInput,
    ItemInput,
    ListInput,
    PreferenceInput,
    ReviewInput,
)
from nexora.identity.models import User

DEFAULT_LIST = "Saved items"
RECENT_LIMIT = 24


# --- Reviews -----------------------------------------------------------------


def rating_rows():
    return (
        select(
            ProductReview.product_id,
            func.avg(ProductReview.rating).label("average"),
            func.count(ProductReview.id).label("count"),
        )
        .where(ProductReview.status == "published")
        .group_by(ProductReview.product_id)
        .subquery()
    )


def ratings(db: Session, product_ids: list[UUID]) -> dict[UUID, dict]:
    rows = rating_rows()
    return {
        product_id: {"average": format(average, ".1f"), "count": count}
        for product_id, average, count in db.execute(
            select(rows).where(rows.c.product_id.in_(product_ids))
        )
    }


def purchased_item(db: Session, user_id: UUID, product_id: UUID) -> UUID | None:
    """A delivered order line for this product, which makes a review verified."""
    return db.scalar(
        select(OrderItem.id)
        .join(Order, OrderItem.order_id == Order.id)
        .join(SellerListing, OrderItem.listing_id == SellerListing.id)
        .join(ProductVariant, SellerListing.variant_id == ProductVariant.id)
        .where(
            Order.buyer_id == user_id,
            Order.status == "fulfilled",
            ProductVariant.product_id == product_id,
        )
        .order_by(Order.created_at.desc())
        .limit(1)
    )


def review_view(review: ProductReview, author: str) -> dict:
    return {
        "id": review.id,
        "product_id": review.product_id,
        "rating": review.rating,
        "title": review.title,
        "body": review.body,
        "author": author,
        "status": review.status,
        "created_at": review.created_at,
        "verified_purchase": True,
    }


def product_reviews(db: Session, product_id: UUID, page: int) -> dict:
    visible = (
        ProductReview.product_id == product_id,
        ProductReview.status == "published",
    )
    counts = dict(
        db.execute(
            select(ProductReview.rating, func.count())
            .where(*visible)
            .group_by(ProductReview.rating)
        ).all()
    )
    rows = db.execute(
        select(ProductReview, User.display_name)
        .join(User, ProductReview.user_id == User.id)
        .where(*visible)
        .order_by(ProductReview.created_at.desc(), ProductReview.id)
        .offset((page - 1) * 10)
        .limit(10)
    ).all()
    return {
        "items": [review_view(*row) for row in rows],
        "total": sum(counts.values()),
        "page": page,
        "size": 10,
        "distribution": {str(star): counts.get(star, 0) for star in range(5, 0, -1)},
        "average": ratings(db, [product_id]).get(product_id, {}).get("average"),
    }


def write_review(db: Session, user: User, data: ReviewInput) -> dict:
    item = purchased_item(db, user.id, data.product_id)
    if item is None:
        raise HTTPException(403, "You can review a product after it has been delivered")
    values = {
        "order_item_id": item,
        "rating": data.rating,
        "title": data.title,
        "body": data.body,
    }
    review = db.scalar(
        insert(ProductReview)
        .values(product_id=data.product_id, user_id=user.id, **values)
        .on_conflict_do_update(
            index_elements=[ProductReview.product_id, ProductReview.user_id],
            # Editing does not republish a review an admin has hidden.
            set_=values,
        )
        .returning(ProductReview)
    )
    return review_view(review, user.display_name)


# --- Lists -------------------------------------------------------------------


def owned_list(db: Session, user_id: UUID, list_id: UUID, *, lock=False) -> SavedList:
    statement = select(SavedList).where(
        SavedList.id == list_id, SavedList.user_id == user_id
    )
    found = db.scalar(statement.with_for_update() if lock else statement)
    if found is None:
        raise HTTPException(404, "List not found")
    return found


def visible_products(db: Session, product_ids) -> set[UUID]:
    return set(
        db.scalars(
            select(Product.id).where(
                Product.id.in_(product_ids), Product.status == "approved"
            )
        )
    )


def list_views(db: Session, user_id: UUID) -> list[dict]:
    lists = list(
        db.scalars(
            select(SavedList)
            .where(SavedList.user_id == user_id)
            .order_by(SavedList.created_at, SavedList.id)
        )
    )
    rows = db.execute(
        select(SavedItem, Product)
        .join(Product, SavedItem.product_id == Product.id)
        .where(SavedItem.list_id.in_([entry.id for entry in lists]))
        .order_by(SavedItem.created_at.desc(), SavedItem.id)
    ).all()
    products = {product.id: product for _, product in rows}
    cards = {
        view["id"]: view
        for view in catalog.storefront_views(db, list(products.values()))
    }
    offers = catalog.public_offers(db, list(products))
    items = defaultdict(list)
    for item, product in rows:
        # Archived products stay on the list, marked, so nothing vanishes.
        listed = product.status == "approved"
        best = next(
            (offer for offer in offers[product.id] if offer["available"] > 0), None
        )
        items[item.list_id].append(
            {
                "quantity": item.quantity,
                "saved_at": item.created_at,
                "available": listed and best is not None,
                "listed": listed,
                "offer": {
                    key: best[key]
                    for key in (
                        "id",
                        "unit_price",
                        "seller",
                        "delivery_days",
                        "available",
                    )
                }
                if listed and best
                else None,
                "product": cards[product.id],
            }
        )
    return [
        {
            "id": entry.id,
            "name": entry.name,
            "kind": entry.kind,
            "created_at": entry.created_at,
            "items": items[entry.id],
            "total": format(
                sum(
                    (
                        Decimal(row["offer"]["unit_price"]) * row["quantity"]
                        for row in items[entry.id]
                        if row["offer"]
                    ),
                    Decimal(0),
                ),
                ".2f",
            ),
        }
        for entry in lists
    ]


def add_items(db: Session, list_id: UUID, items: list[ItemInput]) -> None:
    known = visible_products(db, [item.product_id for item in items])
    if any(item.product_id not in known for item in items):
        raise HTTPException(404, "Product not found")
    for item in items:
        db.execute(
            insert(SavedItem)
            .values(list_id=list_id, product_id=item.product_id, quantity=item.quantity)
            .on_conflict_do_update(
                index_elements=[SavedItem.list_id, SavedItem.product_id],
                set_={"quantity": item.quantity},
            )
        )


def create_list(db: Session, user_id: UUID, data: ListInput) -> UUID:
    if (db.scalar(select(func.count()).where(SavedList.user_id == user_id)) or 0) >= 50:
        raise HTTPException(409, "You can keep up to 50 lists")
    list_id = db.scalar(
        insert(SavedList)
        .values(user_id=user_id, name=data.name, kind=data.kind)
        .on_conflict_do_nothing(index_elements=[SavedList.user_id, SavedList.name])
        .returning(SavedList.id)
    )
    if list_id is None:
        raise HTTPException(409, "You already have a list with this name")
    add_items(db, list_id, data.items)
    return list_id


def default_list(db: Session, user_id: UUID) -> UUID:
    db.execute(
        insert(SavedList)
        .values(user_id=user_id, name=DEFAULT_LIST)
        .on_conflict_do_nothing(index_elements=[SavedList.user_id, SavedList.name])
    )
    return db.scalar(
        select(SavedList.id).where(
            SavedList.user_id == user_id, SavedList.name == DEFAULT_LIST
        )
    )


def rename_list(db: Session, user_id: UUID, list_id: UUID, name: str) -> None:
    entry = owned_list(db, user_id, list_id, lock=True)
    taken = db.scalar(
        select(SavedList.id).where(
            SavedList.user_id == user_id,
            SavedList.name == name,
            SavedList.id != list_id,
        )
    )
    if taken:
        raise HTTPException(409, "You already have a list with this name")
    entry.name = name
    db.flush()


def saved_product_ids(db: Session, user_id: UUID) -> list[UUID]:
    return list(
        db.scalars(
            select(SavedItem.product_id)
            .join(SavedList, SavedItem.list_id == SavedList.id)
            .where(SavedList.user_id == user_id)
            .distinct()
        )
    )


def unsave(db: Session, user_id: UUID, product_id: UUID) -> None:
    """Take a product out of every list, which is what an unsave button means."""
    db.execute(
        delete(SavedItem).where(
            SavedItem.product_id == product_id,
            SavedItem.list_id.in_(
                select(SavedList.id).where(SavedList.user_id == user_id)
            ),
        )
    )


def merge_saved(db: Session, user_id: UUID, product_ids: list[UUID]) -> int:
    already = set(saved_product_ids(db, user_id))
    fresh = visible_products(db, product_ids) - already
    if fresh:
        list_id = default_list(db, user_id)
        add_items(db, list_id, [ItemInput(product_id=key) for key in fresh])
    return len(fresh)


# --- Recently viewed ---------------------------------------------------------


def record_views(db: Session, user_id: UUID, product_ids: list[UUID]) -> None:
    known = visible_products(db, product_ids)
    # The newest view comes first in the list, so write the oldest first.
    for product_id in reversed([key for key in product_ids if key in known]):
        db.execute(
            insert(RecentView)
            .values(
                user_id=user_id, product_id=product_id, viewed_at=func.clock_timestamp()
            )
            .on_conflict_do_update(
                index_elements=[RecentView.user_id, RecentView.product_id],
                set_={"viewed_at": func.clock_timestamp()},
            )
        )
    keep = (
        select(RecentView.product_id)
        .where(RecentView.user_id == user_id)
        .order_by(RecentView.viewed_at.desc())
        .limit(RECENT_LIMIT)
    )
    db.execute(
        delete(RecentView).where(
            RecentView.user_id == user_id, RecentView.product_id.not_in(keep)
        )
    )


def recent_products(db: Session, user_id: UUID) -> list[dict]:
    products = list(
        db.scalars(
            select(Product)
            .join(RecentView, RecentView.product_id == Product.id)
            .where(RecentView.user_id == user_id, Product.status == "approved")
            .order_by(RecentView.viewed_at.desc())
        )
    )
    return catalog.storefront_views(db, products)


# --- Alerts and notifications ------------------------------------------------


def notify(
    db: Session, user_id: UUID, kind: str, title: str, body: str, link: str | None
) -> None:
    preference = db.get(NotificationPreference, user_id)
    if preference is not None and not getattr(preference, kind):
        return
    db.add(
        Notification(
            user_id=user_id, kind=kind, title=title[:160], body=body[:400], link=link
        )
    )


def alert_views(db: Session, user_id: UUID) -> list[dict]:
    rows = db.execute(
        select(ProductAlert, Product)
        .join(Product, ProductAlert.product_id == Product.id)
        .where(ProductAlert.user_id == user_id)
        .order_by(ProductAlert.created_at.desc(), ProductAlert.id)
    ).all()
    cards = {
        view["id"]: view
        for view in catalog.storefront_views(
            db, list({product.id: product for _, product in rows}.values())
        )
    }
    return [
        {
            "id": alert.id,
            "kind": alert.kind,
            "target": format(alert.target, ".2f") if alert.target is not None else None,
            "triggered_at": alert.triggered_at,
            "product": cards[product.id],
        }
        for alert, product in rows
    ]


def save_alert(db: Session, user_id: UUID, data: AlertInput) -> None:
    if data.product_id not in visible_products(db, [data.product_id]):
        raise HTTPException(404, "Product not found")
    db.execute(
        insert(ProductAlert)
        .values(user_id=user_id, **data.model_dump())
        .on_conflict_do_update(
            index_elements=[
                ProductAlert.user_id,
                ProductAlert.product_id,
                ProductAlert.kind,
            ],
            set_={"target": data.target, "triggered_at": None},
        )
    )


def evaluate_listings(db: Session, listing_ids: list[UUID]) -> None:
    """Fire waiting alerts for the products whose price or stock just changed."""
    product_ids = set(
        db.scalars(
            select(ProductVariant.product_id)
            .join(SellerListing, SellerListing.variant_id == ProductVariant.id)
            .where(SellerListing.id.in_(listing_ids))
        )
    )
    alerts = list(
        db.scalars(
            select(ProductAlert)
            .where(
                ProductAlert.product_id.in_(product_ids),
                ProductAlert.triggered_at.is_(None),
            )
            .order_by(ProductAlert.id)
            .with_for_update()
        )
    )
    if not alerts:
        return
    offers = catalog.public_offers(db, list({alert.product_id for alert in alerts}))
    for alert in alerts:
        buyable = [
            offer
            for offer in offers[alert.product_id]
            if offer["published"] and offer["available"] > 0
        ]
        if not buyable:
            continue
        best = buyable[0]
        price = Decimal(best["unit_price"])
        if alert.kind == "price" and price > alert.target:
            continue
        alert.triggered_at = func.now()
        notify(
            db,
            alert.user_id,
            "alerts",
            f"{best['name']} is now ₹{price:,.2f}"
            if alert.kind == "price"
            else f"{best['name']} is back in stock",
            f"{best['seller']} has {best['available']} available at ₹{price:,.2f}.",
            f"/shop/{best['product_slug']}",
        )


def notifications(db: Session, user_id: UUID, page: int) -> dict:
    mine = Notification.user_id == user_id
    rows = db.scalars(
        select(Notification)
        .where(mine)
        .order_by(Notification.created_at.desc(), Notification.id)
        .offset((page - 1) * 20)
        .limit(20)
    )
    return {
        "items": [
            {
                "id": row.id,
                "kind": row.kind,
                "title": row.title,
                "body": row.body,
                "link": row.link,
                "read": row.read_at is not None,
                "created_at": row.created_at,
            }
            for row in rows
        ],
        "total": db.scalar(select(func.count()).where(mine)),
        "unread": db.scalar(
            select(func.count()).where(mine, Notification.read_at.is_(None))
        ),
        "page": page,
        "size": 20,
    }


def mark_read(db: Session, user_id: UUID) -> None:
    db.execute(
        update(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
        .values(read_at=func.now())
    )


def preferences(db: Session, user_id: UUID) -> dict:
    row = db.get(NotificationPreference, user_id)
    return {
        "orders": row.orders if row else True,
        "alerts": row.alerts if row else True,
        "support": row.support if row else True,
        # No email or SMS provider is connected, so say so instead of implying it.
        "channels": ["in_app"],
    }


def save_preferences(db: Session, user_id: UUID, data: PreferenceInput) -> dict:
    db.execute(
        insert(NotificationPreference)
        .values(user_id=user_id, **data.model_dump())
        .on_conflict_do_update(
            index_elements=[NotificationPreference.user_id], set_=data.model_dump()
        )
    )
    return preferences(db, user_id)
