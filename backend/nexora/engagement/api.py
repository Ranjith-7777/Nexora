from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import delete, func, or_, select

from nexora.catalog import service as catalog
from nexora.catalog.models import Product
from nexora.commerce import service as commerce
from nexora.db.session import DatabaseSession
from nexora.engagement import service
from nexora.engagement.models import ProductAlert, ProductReview, RecentView, SavedItem
from nexora.engagement.schemas import (
    AlertInput,
    GuestMerge,
    ItemInput,
    ListInput,
    ListRename,
    PreferenceInput,
    ReviewInput,
    ReviewModeration,
)
from nexora.identity.api import Admin, CurrentUser, protect_browser_requests
from nexora.identity.models import User
from nexora.identity.service import audit

router = APIRouter(prefix="/api/v1", dependencies=[Depends(protect_browser_requests)])
Page = Annotated[int, Query(ge=1, le=10000)]


@router.get("/lists")
def lists(db: DatabaseSession, user: CurrentUser):
    return service.list_views(db, user.id)


@router.get("/lists/product-ids")
def saved_ids(db: DatabaseSession, user: CurrentUser):
    return service.saved_product_ids(db, user.id)


@router.post("/lists", status_code=201)
def create_list(data: ListInput, db: DatabaseSession, user: CurrentUser):
    key = service.create_list(db, user.id, data)
    return next(row for row in service.list_views(db, user.id) if row["id"] == key)


@router.put("/lists/{list_id}")
def rename_list(
    list_id: UUID, data: ListRename, db: DatabaseSession, user: CurrentUser
):
    service.rename_list(db, user.id, list_id, data.name)
    return service.list_views(db, user.id)


@router.delete("/lists/{list_id}", status_code=204)
def delete_list(list_id: UUID, db: DatabaseSession, user: CurrentUser):
    db.delete(service.owned_list(db, user.id, list_id, lock=True))


@router.put("/lists/{list_id}/items")
def save_item(list_id: UUID, data: ItemInput, db: DatabaseSession, user: CurrentUser):
    service.owned_list(db, user.id, list_id)
    service.add_items(db, list_id, [data])
    return service.list_views(db, user.id)


@router.delete("/lists/{list_id}/items/{product_id}")
def remove_item(
    list_id: UUID, product_id: UUID, db: DatabaseSession, user: CurrentUser
):
    service.owned_list(db, user.id, list_id)
    db.execute(
        delete(SavedItem).where(
            SavedItem.list_id == list_id, SavedItem.product_id == product_id
        )
    )
    return service.list_views(db, user.id)


@router.post("/lists/{list_id}/cart")
def list_to_cart(list_id: UUID, db: DatabaseSession, user: CurrentUser):
    """Put each item's best in-stock offer in the cart."""
    service.owned_list(db, user.id, list_id)
    entry = next(row for row in service.list_views(db, user.id) if row["id"] == list_id)
    wanted = {
        row["offer"]["id"]: row["quantity"] for row in entry["items"] if row["offer"]
    }
    result = commerce.fill_cart(db, user.id, wanted)
    result["skipped"] = [
        row["product"]["name"] for row in entry["items"] if not row["offer"]
    ]
    return result


@router.put("/saved/{product_id}")
def quick_save(product_id: UUID, db: DatabaseSession, user: CurrentUser):
    list_id = service.default_list(db, user.id)
    service.add_items(db, list_id, [ItemInput(product_id=product_id)])
    return service.saved_product_ids(db, user.id)


@router.delete("/saved/{product_id}")
def quick_unsave(product_id: UUID, db: DatabaseSession, user: CurrentUser):
    service.unsave(db, user.id, product_id)
    return service.saved_product_ids(db, user.id)


@router.post("/account/merge")
def merge_guest(data: GuestMerge, db: DatabaseSession, user: CurrentUser):
    """Bring in what this browser collected before sign-in. Safe to repeat."""
    result = commerce.fill_cart(
        db, user.id, {line.listing_id: line.quantity for line in data.cart}
    )
    service.record_views(db, user.id, data.viewed)
    return {**result, "saved": service.merge_saved(db, user.id, data.saved)}


@router.get("/recent")
def recent(db: DatabaseSession, user: CurrentUser):
    return service.recent_products(db, user.id)


@router.put("/recent/{product_id}", status_code=204)
def record_recent(product_id: UUID, db: DatabaseSession, user: CurrentUser):
    service.record_views(db, user.id, [product_id])


@router.delete("/recent", status_code=204)
def clear_recent(db: DatabaseSession, user: CurrentUser):
    db.execute(delete(RecentView).where(RecentView.user_id == user.id))


@router.get("/catalog/cards")
def cards(
    db: DatabaseSession,
    id: Annotated[list[UUID], Query(max_length=60)] = [],  # noqa: B006
    slug: Annotated[list[str], Query(max_length=60)] = [],  # noqa: B006
):
    """Current cards for products a page already knows by id or by address."""
    found = {}
    for product in db.scalars(
        select(Product).where(
            or_(Product.id.in_(id), Product.slug.in_(slug)),
            Product.status == "approved",
        )
    ):
        found[product.id] = found[product.slug] = product
    wanted = {found[key].id: found[key] for key in [*id, *slug] if key in found}
    return catalog.storefront_views(db, list(wanted.values()))


@router.get("/alerts")
def alerts(db: DatabaseSession, user: CurrentUser):
    return service.alert_views(db, user.id)


@router.post("/alerts", status_code=201)
def create_alert(data: AlertInput, db: DatabaseSession, user: CurrentUser):
    service.save_alert(db, user.id, data)
    return service.alert_views(db, user.id)


@router.delete("/alerts/{alert_id}", status_code=204)
def delete_alert(alert_id: UUID, db: DatabaseSession, user: CurrentUser):
    db.execute(
        delete(ProductAlert).where(
            ProductAlert.id == alert_id, ProductAlert.user_id == user.id
        )
    )


@router.get("/notifications")
def notifications(db: DatabaseSession, user: CurrentUser, page: Page = 1):
    return service.notifications(db, user.id, page)


@router.post("/notifications/read", status_code=204)
def read_notifications(db: DatabaseSession, user: CurrentUser):
    service.mark_read(db, user.id)


@router.get("/account/preferences")
def preferences(db: DatabaseSession, user: CurrentUser):
    return service.preferences(db, user.id)


@router.put("/account/preferences")
def save_preferences(data: PreferenceInput, db: DatabaseSession, user: CurrentUser):
    return service.save_preferences(db, user.id, data)


@router.get("/catalog/products/{slug}/reviews")
def reviews(slug: str, db: DatabaseSession, page: Page = 1):
    return service.product_reviews(db, catalog.published(db, slug).id, page)


@router.get("/account/reviews/{product_id}")
def my_review(product_id: UUID, db: DatabaseSession, user: CurrentUser):
    review = db.scalar(
        select(ProductReview).where(
            ProductReview.product_id == product_id, ProductReview.user_id == user.id
        )
    )
    return {
        "can_review": service.purchased_item(db, user.id, product_id) is not None,
        "review": service.review_view(review, user.display_name) if review else None,
    }


@router.put("/account/reviews")
def write_review(data: ReviewInput, db: DatabaseSession, user: CurrentUser):
    return service.write_review(db, user, data)


@router.get("/admin/reviews")
def moderation_queue(
    db: DatabaseSession,
    _admin: Admin,
    status: Literal["published", "hidden"] = "published",
    page: Page = 1,
):
    rows = db.execute(
        select(ProductReview, User.display_name, Product.name, Product.slug)
        .join(User, ProductReview.user_id == User.id)
        .join(Product, ProductReview.product_id == Product.id)
        .where(ProductReview.status == status)
        .order_by(ProductReview.created_at.desc(), ProductReview.id)
        .offset((page - 1) * 20)
        .limit(20)
    ).all()
    return {
        "items": [
            {
                **service.review_view(review, author),
                "product": name,
                "product_slug": slug,
            }
            for review, author, name, slug in rows
        ],
        "total": db.scalar(select(func.count()).where(ProductReview.status == status)),
        "page": page,
        "size": 20,
    }


@router.put("/admin/reviews/{review_id}")
def moderate(
    review_id: UUID, data: ReviewModeration, db: DatabaseSession, admin: Admin
):
    review = db.get(ProductReview, review_id, with_for_update=True)
    if review is None:
        raise HTTPException(404, "Review not found")
    if review.status != data.status:
        review.status = data.status
        audit(db, f"review.{data.status}", admin.id, review.id)
    return {"id": review.id, "status": review.status}
