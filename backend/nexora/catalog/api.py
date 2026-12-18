from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select

from nexora.catalog import service
from nexora.catalog.inventory import adjust_stock
from nexora.catalog.models import Category, Product, SellerListing
from nexora.catalog.schemas import (
    DescriptionUpdate,
    ImageUpdate,
    ListingInput,
    ListingUpdate,
    ProductInput,
    Review,
    StockUpdate,
)
from nexora.catalog.specifications import (
    CATEGORIES,
    optional_fields,
    validate_attributes,
)
from nexora.commerce.models import Order
from nexora.db.session import DatabaseSession
from nexora.identity.api import Admin, Seller, protect_browser_requests
from nexora.identity.models import SellerProfile
from nexora.identity.service import audit

router = APIRouter(prefix="/api/v1", dependencies=[Depends(protect_browser_requests)])


@router.get("/catalog/categories")
def categories():
    return [
        {
            "slug": slug,
            "name": spec.name,
            "domain": spec.domain,
            "fields": spec.fields,
            "optional_fields": optional_fields(slug, spec),
        }
        for slug, spec in CATEGORIES.items()
    ]


@router.get("/catalog/products")
def products(
    db: DatabaseSession,
    q: Annotated[str, Query(max_length=120)] = "",
    category: Annotated[str | None, Query(max_length=80)] = None,
    domain: Literal["pc", "home"] | None = None,
    page: Annotated[int, Query(ge=1, le=10000)] = 1,
    size: Annotated[int, Query(ge=1, le=48)] = 16,
    minimum: Annotated[Decimal | None, Query(ge=0, le=1_000_000_000)] = None,
    maximum: Annotated[Decimal | None, Query(ge=0, le=1_000_000_000)] = None,
    available: bool = False,
    sort: Literal["relevance", "newest", "price_asc", "price_desc"] = "relevance",
    attribute: Annotated[list[str] | None, Query(max_length=12)] = None,
):
    return service.browse(
        db,
        search=q.strip(),
        category=category,
        domain=domain,
        page=page,
        size=size,
        minimum=minimum,
        maximum=maximum,
        available=available,
        sort=sort,
        filters=attribute or [],
    )


@router.get("/catalog/products/{slug}")
def product_detail(slug: str, db: DatabaseSession):
    product = db.scalar(
        select(Product).where(Product.slug == slug, Product.status == "approved")
    )
    if product is None:
        raise HTTPException(404, "Product not found")
    offers = []
    for row in db.execute(
        service.offer_query()
        .where(
            Product.id == product.id,
            SellerListing.active,
            SellerListing.currency == "INR",
            SellerProfile.status == "approved",
        )
        .order_by(SellerListing.unit_price, SellerListing.id)
    ):
        offer = service.offer_view(row)
        offers.append(
            {
                key: value
                for key, value in offer.items()
                if key not in {"on_hand", "reserved"}
            }
        )
    return {**service.product_views(db, [product])[0], "offers": offers}


def seller_profile(db: DatabaseSession, seller: Seller) -> SellerProfile:
    return service.approved_seller(db, seller.id)


ApprovedSeller = Annotated[SellerProfile, Depends(seller_profile)]


@router.get("/seller/catalog")
def seller_catalog(db: DatabaseSession, seller: ApprovedSeller):
    products = list(
        db.scalars(
            select(Product)
            .where(Product.owner_id == seller.id)
            .order_by(Product.created_at.desc(), Product.id)
        )
    )
    offers = list(
        db.execute(
            service.offer_query()
            .where(SellerListing.seller_id == seller.id)
            .order_by(SellerListing.created_at.desc(), SellerListing.id)
        ).all()
    )
    offer_product_ids = {row[2].id for row in offers}
    offer_categories = (
        dict(
            db.execute(
                select(Product.id, Category.slug)
                .join(Category, Product.category_id == Category.id)
                .where(Product.id.in_(offer_product_ids))
            ).all()
        )
        if offer_product_ids
        else {}
    )
    return {
        "products": service.product_views(db, products),
        "listings": [
            {
                **service.offer_view(row),
                "category": offer_categories.get(row[2].id),
            }
            for row in offers
        ],
    }


@router.post("/seller/products", status_code=201)
def create_product(data: ProductInput, db: DatabaseSession, seller: ApprovedSeller):
    return service.product_views(db, [service.create_product(db, seller, data)])[0]


@router.put("/seller/products/{product_id}/images")
def replace_images(
    product_id: UUID, data: ImageUpdate, db: DatabaseSession, seller: ApprovedSeller
):
    return service.product_views(
        db, [service.replace_images(db, seller.id, product_id, data.images)]
    )[0]


@router.put("/seller/products/{product_id}/description")
def change_description(
    product_id: UUID,
    data: DescriptionUpdate,
    db: DatabaseSession,
    seller: ApprovedSeller,
):
    product = service.replace_description(db, seller.id, product_id, data.description)
    return service.product_views(db, [product])[0]


@router.post("/seller/listings", status_code=201)
def create_listing(data: ListingInput, db: DatabaseSession, seller: ApprovedSeller):
    listing = service.create_listing(db, seller, data)
    return service.offer_view(
        db.execute(service.offer_query().where(SellerListing.id == listing)).one()
    )


def owned_listing(
    listing_id: UUID, db: DatabaseSession, seller: ApprovedSeller
) -> SellerListing:
    listing = db.scalar(
        select(SellerListing)
        .where(SellerListing.id == listing_id, SellerListing.seller_id == seller.id)
        .with_for_update()
    )
    if listing is None:
        raise HTTPException(404, "Listing not found")
    return listing


OwnedListing = Annotated[SellerListing, Depends(owned_listing)]


@router.put("/seller/listings/{listing_id}")
def update_listing(data: ListingUpdate, db: DatabaseSession, listing: OwnedListing):
    listing.unit_price = data.unit_price
    listing.delivery_days = data.delivery_days
    listing.active = data.active
    return service.offer_view(
        db.execute(service.offer_query().where(SellerListing.id == listing.id)).one()
    )


@router.put("/seller/listings/{listing_id}/inventory")
def set_inventory(data: StockUpdate, db: DatabaseSession, listing: OwnedListing):
    adjust_stock(db, listing.id, data.stock)
    return service.offer_view(
        db.execute(service.offer_query().where(SellerListing.id == listing.id)).one()
    )


@router.get("/admin/marketplace")
def overview(db: DatabaseSession, _admin: Admin):
    return {
        "products": db.scalar(select(func.count()).select_from(Product)),
        "pending": db.scalar(
            select(func.count()).select_from(Product).where(Product.status == "pending")
        ),
        "active_listings": db.scalar(
            select(func.count()).select_from(SellerListing).where(SellerListing.active)
        ),
        "approved_sellers": db.scalar(
            select(func.count())
            .select_from(SellerProfile)
            .where(SellerProfile.status == "approved")
        ),
        "orders": db.scalar(select(func.count()).select_from(Order)),
    }


@router.get("/admin/catalog")
def review_queue(
    db: DatabaseSession,
    _admin: Admin,
    status: Literal["pending", "approved", "rejected", "archived"] = "pending",
    page: Annotated[int, Query(ge=1, le=10000)] = 1,
):
    query = select(Product).where(Product.status == status)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = list(
        db.scalars(
            query.order_by(Product.created_at.desc(), Product.id)
            .offset((page - 1) * 20)
            .limit(20)
        )
    )
    return {
        "items": service.product_views(db, rows),
        "total": total,
        "page": page,
        "size": 20,
    }


@router.put("/admin/catalog/{product_id}/review")
def review_product(product_id: UUID, data: Review, db: DatabaseSession, admin: Admin):
    product = db.get(Product, product_id, with_for_update=True)
    if product is None:
        raise HTTPException(404, "Product not found")
    view = service.product_views(db, [product])[0]
    if data.decision == "approved":
        validate_attributes(view["category"], view["attributes"])
        if not view["variants"]:
            raise HTTPException(
                422, "A canonical product requires a variant before approval"
            )
    if product.status != data.decision:
        product.status = data.decision
        audit(db, f"product.{data.decision}", admin.id, product.id)
    return {**view, "status": product.status}
