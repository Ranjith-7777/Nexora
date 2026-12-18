from collections import defaultdict
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import case, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, load_only

from nexora.catalog.inventory import reserved_quantity
from nexora.catalog.models import (
    Category,
    Inventory,
    Product,
    ProductAttribute,
    ProductImage,
    ProductVariant,
    SellerListing,
)
from nexora.catalog.schemas import ImageInput, ListingInput, ProductInput
from nexora.catalog.specifications import (
    CATEGORIES,
    category_spec,
    normalize,
    validate_attributes,
)
from nexora.identity.models import SellerProfile


def category_id(db: Session, slug: str) -> UUID:
    spec = category_spec(slug)
    db.execute(
        insert(Category)
        .values(slug=slug, name=spec.name)
        .on_conflict_do_nothing(index_elements=[Category.slug])
    )
    return db.scalar(select(Category.id).where(Category.slug == slug))


def approved_seller(db: Session, user_id: UUID) -> SellerProfile:
    seller = db.scalar(
        select(SellerProfile).where(
            SellerProfile.user_id == user_id, SellerProfile.status == "approved"
        )
    )
    if seller is None:
        raise HTTPException(403, "Seller approval is required")
    return seller


def image_records(product_id: UUID, images: list[ImageInput]):
    return [
        ProductImage(product_id=product_id, position=index, **image.model_dump())
        for index, image in enumerate(images)
    ]


def create_product(db: Session, seller: SellerProfile, data: ProductInput) -> Product:
    attributes = validate_attributes(data.category, data.attributes)
    category = category_id(db, data.category)
    slug = f"{data.category}-{data.sku.lower()}"
    product = db.scalar(
        insert(Product)
        .values(
            category_id=category,
            name=data.name,
            slug=slug,
            description=data.description,
            owner_id=seller.id,
            manufacturer=data.manufacturer,
            model_name=data.model_name,
        )
        .on_conflict_do_nothing(index_elements=[Product.slug])
        .returning(Product)
    )
    if product is None:
        raise HTTPException(409, "A product with this canonical SKU already exists")
    sku = db.scalar(
        insert(ProductVariant)
        .values(product_id=product.id, sku=data.sku, name="Standard")
        .on_conflict_do_nothing(index_elements=[ProductVariant.sku])
        .returning(ProductVariant.id)
    )
    if sku is None:
        raise HTTPException(409, "A product with this canonical SKU already exists")
    db.add_all(
        ProductAttribute(product_id=product.id, name=key, value=value)
        for key, value in attributes.items()
    )
    db.add_all(image_records(product.id, data.images))
    db.flush()
    return product


def replace_images(
    db: Session, owner: UUID, product_id: UUID, images: list[ImageInput]
) -> Product:
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.owner_id == owner)
        .with_for_update()
    )
    if product is None:
        raise HTTPException(404, "Product not found")
    managed = list(
        db.scalars(
            select(ProductImage)
            .where(
                ProductImage.product_id == product.id, ProductImage.content.is_not(None)
            )
            .order_by(ProductImage.position)
        )
    )
    if len(managed) + len(images) > 6:
        raise HTTPException(422, "A product supports up to six images")
    removed = db.scalars(
        delete(ProductImage)
        .where(ProductImage.product_id == product.id, ProductImage.content.is_(None))
        .returning(ProductImage.id)
    )
    from nexora.intelligence.pipeline import invalidate

    for image_id in removed:
        invalidate(db, product.id, str(image_id))
    offset = max((item.position for item in managed), default=-1) + 1
    records = image_records(product.id, images)
    for record in records:
        record.position += offset
    db.add_all(records)
    if product.status != "archived":
        product.status = "pending"
    db.flush()
    return product


def replace_description(
    db: Session, owner: UUID, product_id: UUID, description: str
) -> Product:
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.owner_id == owner)
        .with_for_update()
    )
    if product is None:
        raise HTTPException(404, "Product not found")
    if product.description == description:
        return product
    product.description = description
    if product.status != "archived":
        product.status = "pending"
    from nexora.intelligence.pipeline import invalidate

    invalidate(db, product.id, "text")
    db.flush()
    return product


def create_listing(db: Session, seller: SellerProfile, data: ListingInput) -> UUID:
    product = db.scalar(
        select(Product)
        .join(ProductVariant)
        .where(ProductVariant.id == data.variant_id)
        .with_for_update(of=Product, read=True)
    )
    if product is None or (
        product.status != "approved" and product.owner_id != seller.id
    ):
        raise HTTPException(404, "Product variant not found")
    listing_id = db.scalar(
        insert(SellerListing)
        .values(
            seller_id=seller.id,
            variant_id=data.variant_id,
            unit_price=data.unit_price,
            currency="INR",
            delivery_days=data.delivery_days,
            active=True,
        )
        .on_conflict_do_nothing(
            index_elements=[SellerListing.seller_id, SellerListing.variant_id]
        )
        .returning(SellerListing.id)
    )
    if listing_id is None:
        raise HTTPException(409, "You already list this variant")
    db.add(Inventory(listing_id=listing_id, on_hand=data.stock))
    db.flush()
    return listing_id


def offer_query():
    return (
        select(
            SellerListing,
            ProductVariant,
            Product,
            SellerProfile.business_name,
            Inventory.on_hand,
            reserved_quantity(SellerListing.id).label("reserved"),
        )
        .join(ProductVariant, SellerListing.variant_id == ProductVariant.id)
        .join(Product, ProductVariant.product_id == Product.id)
        .join(SellerProfile, SellerListing.seller_id == SellerProfile.id)
        .outerjoin(Inventory, SellerListing.id == Inventory.listing_id)
    )


def offer_view(row):
    listing, variant, product, seller, stock, reserved = row
    stock = stock or 0
    return {
        "id": listing.id,
        "variant_id": variant.id,
        "sku": variant.sku,
        "product_id": product.id,
        "product_slug": product.slug,
        "name": product.name,
        "seller_id": listing.seller_id,
        "seller": seller,
        "unit_price": format(listing.unit_price, ".2f"),
        "currency": listing.currency,
        "delivery_days": listing.delivery_days,
        "available": stock - reserved,
        "reserved": reserved,
        "on_hand": stock,
        "active": listing.active,
        "published": product.status == "approved",
    }


def product_views(db: Session, products: list[Product], prices: dict | None = None):
    ids = [product.id for product in products]
    categories = dict(
        db.execute(
            select(Category.id, Category.slug).where(
                Category.id.in_([product.category_id for product in products])
            )
        ).all()
    )
    images = defaultdict(list)
    for image in db.scalars(
        select(ProductImage)
        .options(
            load_only(
                ProductImage.product_id,
                ProductImage.position,
                ProductImage.url,
                ProductImage.alt_text,
            )
        )
        .where(ProductImage.product_id.in_(ids))
        .order_by(ProductImage.position)
    ):
        images[image.product_id].append({"url": image.url, "alt_text": image.alt_text})
    attrs = defaultdict(dict)
    for attribute in db.scalars(
        select(ProductAttribute).where(ProductAttribute.product_id.in_(ids))
    ):
        attrs[attribute.product_id][attribute.name] = attribute.value
    variants = defaultdict(list)
    for variant in db.scalars(
        select(ProductVariant)
        .where(ProductVariant.product_id.in_(ids))
        .order_by(ProductVariant.sku)
    ):
        variants[variant.product_id].append(
            {"id": variant.id, "sku": variant.sku, "name": variant.name}
        )
    return [
        {
            "id": product.id,
            "slug": product.slug,
            "name": product.name,
            "description": product.description,
            "category": categories[product.category_id],
            "status": product.status,
            "domain": CATEGORIES[categories[product.category_id]].domain
            if categories[product.category_id] in CATEGORIES
            else None,
            "synthetic": product.synthetic,
            "manufacturer": product.manufacturer,
            "model_name": product.model_name,
            "images": images[product.id],
            "attributes": attrs[product.id],
            "variants": variants[product.id],
            "from_price": format(prices[product.id], ".2f")
            if prices and prices.get(product.id) is not None
            else None,
        }
        for product in products
    ]


def catalogue_statement(
    db: Session,
    *,
    search: str,
    category: str | None,
    domain: str | None,
    minimum: Decimal | None,
    maximum: Decimal | None,
    available: bool,
    filters: list[str],
):
    if category:
        category_spec(category)
    if minimum is not None and maximum is not None and maximum < minimum:
        raise HTTPException(422, "Maximum price must be at least the minimum price")
    offer_filters = [
        SellerListing.active,
        SellerListing.currency == "INR",
        SellerProfile.status == "approved",
    ]
    if minimum is not None:
        offer_filters.append(SellerListing.unit_price >= minimum)
    if maximum is not None:
        offer_filters.append(SellerListing.unit_price <= maximum)
    if available:
        offer_filters.append(Inventory.on_hand > reserved_quantity(SellerListing.id))
    price_rows = (
        select(
            ProductVariant.product_id,
            func.min(SellerListing.unit_price).label("price"),
            func.count(SellerListing.id).label("offer_count"),
        )
        .join(SellerListing)
        .join(SellerProfile, SellerListing.seller_id == SellerProfile.id)
        .join(Inventory, SellerListing.id == Inventory.listing_id)
        .where(*offer_filters)
        .group_by(ProductVariant.product_id)
        .subquery()
    )
    statement = (
        select(Product, price_rows.c.price, price_rows.c.offer_count)
        .join(Category)
        .outerjoin(price_rows, price_rows.c.product_id == Product.id)
        .where(Product.status == "approved")
    )
    if category:
        statement = statement.where(Category.slug == category)
    if domain:
        statement = statement.where(
            Category.slug.in_(
                [key for key, spec in CATEGORIES.items() if spec.domain == domain]
            )
        )
    if search:
        statement = statement.where(
            or_(
                Product.name.icontains(search, autoescape=True),
                Product.description.icontains(search, autoescape=True),
                select(ProductVariant.id)
                .where(
                    ProductVariant.product_id == Product.id,
                    ProductVariant.sku.icontains(search, autoescape=True),
                )
                .exists(),
            )
        )
    if minimum is not None or maximum is not None or available:
        statement = statement.where(price_rows.c.price.is_not(None))
    for entry in filters:
        name, separator, value = entry.partition(":")
        fields = category_spec(category).fields if category else {}
        if not separator or name not in fields:
            raise HTTPException(422, "Choose a category and a valid attribute filter")
        value = normalize(fields[name], value)
        statement = statement.where(
            select(ProductAttribute.id)
            .where(
                ProductAttribute.product_id == Product.id,
                ProductAttribute.name == name,
                func.lower(ProductAttribute.value) == value.lower(),
            )
            .exists()
        )
    return statement, price_rows


def browse(
    db: Session,
    *,
    search: str,
    category: str | None,
    domain: str | None,
    page: int,
    size: int,
    minimum: Decimal | None,
    maximum: Decimal | None,
    available: bool,
    sort: str,
    filters: list[str],
):
    statement, price_rows = catalogue_statement(
        db,
        search=search,
        category=category,
        domain=domain,
        minimum=minimum,
        maximum=maximum,
        available=available,
        filters=filters,
    )
    ordering = {
        "price_asc": price_rows.c.price.asc().nulls_last(),
        "price_desc": price_rows.c.price.desc().nulls_last(),
        "newest": Product.created_at.desc(),
        "relevance": case(
            (Product.name.istartswith(search, autoescape=True), 0), else_=1
        ),
    }
    total = db.scalar(select(func.count()).select_from(statement.subquery()))
    rows = db.execute(
        statement.order_by(ordering[sort], Product.name, Product.id)
        .offset((page - 1) * size)
        .limit(size)
    ).all()
    return {
        "items": product_views(
            db, [row[0] for row in rows], {row[0].id: row[1] for row in rows}
        ),
        "page": page,
        "size": size,
        "total": total,
    }
