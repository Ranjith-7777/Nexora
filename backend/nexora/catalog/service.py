import re
from collections import defaultdict
from decimal import Decimal
from difflib import get_close_matches
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, case, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, load_only

from nexora.catalog.inventory import reserved_quantity
from nexora.catalog.models import (
    Category,
    Inventory,
    PriceSnapshot,
    Product,
    ProductAttribute,
    ProductImage,
    ProductVariant,
    SellerListing,
)
from nexora.catalog.schemas import (
    ImageInput,
    ListingInput,
    ProductInput,
    VariantInput,
)
from nexora.catalog.specifications import (
    CATEGORIES,
    category_spec,
    normalize,
    optional_fields,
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


def category_slugs(db: Session, product_ids: list[UUID]) -> dict[UUID, str]:
    return dict(
        db.execute(
            select(Product.id, Category.slug)
            .join(Category, Product.category_id == Category.id)
            .where(Product.id.in_(product_ids))
        ).all()
    )


def record_price(db: Session, listing_id: UUID, unit_price: Decimal) -> None:
    """Keep the price a seller set. Unchanged prices are not repeated."""
    latest = db.scalar(
        select(PriceSnapshot.unit_price)
        .where(PriceSnapshot.listing_id == listing_id)
        .order_by(PriceSnapshot.created_at.desc())
        .limit(1)
    )
    if latest != unit_price:
        db.add(PriceSnapshot(listing_id=listing_id, unit_price=unit_price))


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
    record_price(db, listing_id, data.unit_price)
    db.flush()
    return listing_id


def create_variant(
    db: Session, owner: UUID, product_id: UUID, data: VariantInput
) -> Product:
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.owner_id == owner)
        .with_for_update()
    )
    if product is None:
        raise HTTPException(404, "Product not found")
    created = db.scalar(
        insert(ProductVariant)
        .values(product_id=product.id, **data.model_dump())
        .on_conflict_do_nothing(index_elements=[ProductVariant.sku])
        .returning(ProductVariant.id)
    )
    if created is None:
        raise HTTPException(409, "This SKU is already in use")
    return product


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
            {
                "id": variant.id,
                "sku": variant.sku,
                "name": variant.name,
                "options": variant.options,
            }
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


def search_terms(search: str) -> list[str]:
    return [term for term in re.split(r"[\s,]+", search) if term][:12]


# Everyday words for the categories, so "desk" finds tables and "GPU" finds
# graphics cards. Singular forms only: a trailing "s" is dropped before lookup.
EVERYDAY_WORDS = {
    "processors": "processor cpu chip",
    "graphics-cards": "gpu graphic graphics",
    "motherboards": "motherboard mainboard",
    "ram": "memory ram",
    "storage": "ssd hdd drive disk storage",
    "power-supplies": "psu supply",
    "cabinets": "case chassis cabinet tower",
    "cooling-systems": "cooler cooling heatsink",
    "monitors": "monitor screen display",
    "peripherals": "keyboard mouse webcam headset",
    "beds": "bed",
    "sofas": "sofa couch settee",
    "tables": "table desk",
    "chairs": "chair seat stool",
    "wardrobes": "wardrobe cupboard closet almirah",
    "rugs": "rug carpet mat",
    "lighting": "lamp light lighting",
    "shelves": "shelf shelves bookcase bookshelf rack",
    "decorative-accessories": "decor vase plant planter clock mirror",
}
CATEGORY_WORDS = {
    word: slug for slug, words in EVERYDAY_WORDS.items() for word in words.split()
}


def named_category(term: str) -> str | None:
    word = term.lower()
    return CATEGORY_WORDS.get(word) or CATEGORY_WORDS.get(word.removesuffix("s"))


def term_matches(term: str):
    """Where a shopper would expect one word to be found."""
    slug = named_category(term)
    if slug == "peripherals" or slug == "decorative-accessories":
        # These categories mix object types, so the word must match the product.
        slug = None
    return or_(
        Product.name.icontains(term, autoescape=True),
        *([Category.slug == slug] if slug else []),
        # Whole words only: "desk" should not find every "desktop" part.
        Product.description.regexp_match(rf"\m{re.escape(term)}s?\M", flags="i"),
        Product.manufacturer.icontains(term, autoescape=True),
        Category.name.icontains(term, autoescape=True),
        select(ProductVariant.id)
        .where(
            ProductVariant.product_id == Product.id,
            ProductVariant.sku.icontains(term, autoescape=True),
        )
        .exists(),
        select(ProductAttribute.id)
        .where(
            ProductAttribute.product_id == Product.id,
            func.lower(ProductAttribute.value) == term.lower(),
        )
        .exists(),
    )


def attribute_filters(category: str | None, filters: list[str]) -> dict[str, list[str]]:
    """Group ``name:value`` entries. Values of one attribute are alternatives."""
    fields = category_spec(category).fields if category else {}
    grouped = defaultdict(list)
    for entry in filters:
        name, separator, value = entry.partition(":")
        if not separator or name not in fields:
            raise HTTPException(422, "Choose a category and a valid attribute filter")
        grouped[name].append(normalize(fields[name], value).lower())
    return grouped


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
    brands: list[str] | None = None,
    rating: int | None = None,
    loose: bool = False,
):
    if category:
        category_spec(category)
    if minimum is not None and maximum is not None and maximum < minimum:
        raise HTTPException(422, "Maximum price must be at least the minimum price")
    in_stock = Inventory.on_hand > reserved_quantity(SellerListing.id)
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
        offer_filters.append(in_stock)
    price_rows = (
        select(
            ProductVariant.product_id,
            func.min(SellerListing.unit_price).label("price"),
            func.count(SellerListing.id).label("offer_count"),
            func.bool_or(in_stock).label("in_stock"),
        )
        .select_from(ProductVariant)
        .join(SellerListing, SellerListing.variant_id == ProductVariant.id)
        .join(SellerProfile, SellerListing.seller_id == SellerProfile.id)
        .join(Inventory, SellerListing.id == Inventory.listing_id)
        .where(*offer_filters)
        .group_by(ProductVariant.product_id)
        .subquery()
    )
    statement = (
        select(Product, price_rows.c.price, price_rows.c.offer_count)
        .select_from(Product)
        .join(Category, Product.category_id == Category.id)
        .outerjoin(price_rows, price_rows.c.product_id == Product.id)
        .where(Product.status == "approved", ~Category.hidden)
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
        matches = [term_matches(term) for term in search_terms(search)]
        statement = statement.where(or_(*matches) if loose else and_(*matches))
    if brands:
        statement = statement.where(
            func.lower(Product.manufacturer).in_([brand.lower() for brand in brands])
        )
    if rating is not None:
        from nexora.engagement.service import rating_rows

        rows = rating_rows()
        statement = statement.where(
            Product.id.in_(select(rows.c.product_id).where(rows.c.average >= rating))
        )
    if minimum is not None or maximum is not None or available:
        statement = statement.where(price_rows.c.price.is_not(None))
    for name, values in attribute_filters(category, filters).items():
        statement = statement.where(
            select(ProductAttribute.id)
            .where(
                ProductAttribute.product_id == Product.id,
                ProductAttribute.name == name,
                func.lower(ProductAttribute.value).in_(values),
            )
            .exists()
        )
    return statement, price_rows


def with_storefront(db: Session, views: list[dict], stock: dict[UUID, bool]):
    from nexora.engagement.service import ratings

    scores = ratings(db, [view["id"] for view in views])
    return [
        {
            **view,
            "in_stock": bool(stock.get(view["id"])),
            "rating": scores.get(view["id"]),
        }
        for view in views
    ]


def storefront_views(db: Session, products: list[Product]) -> list[dict]:
    """Product cards with the lowest live price, stock, rating and best offer."""
    prices, offers = {}, {}
    for product_id, listing_id, price, in_stock in db.execute(
        select(
            ProductVariant.product_id,
            SellerListing.id,
            SellerListing.unit_price,
            Inventory.on_hand > reserved_quantity(SellerListing.id),
        )
        .select_from(ProductVariant)
        .join(SellerListing, SellerListing.variant_id == ProductVariant.id)
        .join(SellerProfile, SellerListing.seller_id == SellerProfile.id)
        .join(Inventory, SellerListing.id == Inventory.listing_id)
        .where(
            ProductVariant.product_id.in_([product.id for product in products]),
            SellerListing.active,
            SellerListing.currency == "INR",
            SellerProfile.status == "approved",
        )
        .order_by(SellerListing.unit_price, SellerListing.id)
    ):
        prices.setdefault(product_id, price)
        if in_stock:
            offers.setdefault(product_id, {"id": listing_id, "unit_price": price})
    views = product_views(db, products, prices)
    return [
        {**view, "offer": offers.get(view["id"])}
        for view in with_storefront(db, views, dict.fromkeys(offers, True))
    ]


def browse(
    db: Session, *, search: str, page: int, size: int, sort: str, **filters
) -> dict:
    statement, price_rows = catalogue_statement(db, search=search, **filters)
    first = (search_terms(search) or [""])[0]
    ordering = {
        "price_asc": [price_rows.c.price.asc().nulls_last()],
        "price_desc": [price_rows.c.price.desc().nulls_last()],
        "newest": [Product.created_at.desc()],
        "relevance": [
            case(
                (Product.name.istartswith(search, autoescape=True), 0),
                (Product.name.icontains(search, autoescape=True), 1),
                (Category.name.icontains(first, autoescape=True), 2),
                (Category.slug == (named_category(first) or ""), 2),
                (Product.name.icontains(first, autoescape=True), 3),
                else_=4,
            )
        ],
    }
    if sort == "rating":
        from nexora.engagement.service import rating_rows

        rows = rating_rows()
        statement = statement.outerjoin(rows, rows.c.product_id == Product.id)
        ordering["rating"] = [
            rows.c.average.desc().nulls_last(),
            rows.c.count.desc().nulls_last(),
        ]
    total = db.scalar(
        select(func.count()).select_from(
            statement.with_only_columns(Product.id).subquery()
        )
    )
    rows = db.execute(
        statement.add_columns(price_rows.c.in_stock)
        .order_by(*ordering[sort], Product.name, Product.id)
        .offset((page - 1) * size)
        .limit(size)
    ).all()
    views = product_views(
        db, [row[0] for row in rows], {row[0].id: row[1] for row in rows}
    )
    return {
        "items": with_storefront(db, views, {row[0].id: row[3] for row in rows}),
        "page": page,
        "size": size,
        "total": total,
        "recovery": recover_search(db, search, filters)
        if search and not total and not filters.get("loose")
        else None,
    }


def facets(db: Session, *, search: str, **filters) -> dict:
    """Counts for each filter, ignoring that filter's own current choice."""

    def matching(**changes):
        statement, price_rows = catalogue_statement(
            db, search=search, **{**filters, **changes}
        )
        return statement, price_rows

    def tally(statement, column):
        rows = statement.with_only_columns(column, func.count(Product.id)).group_by(
            column
        )
        return [
            {"value": value, "count": count}
            for value, count in db.execute(rows.order_by(func.count().desc(), column))
            if value is not None
        ]

    category = filters["category"]
    chosen = attribute_filters(category, filters["filters"])
    everywhere, _ = matching(category=None, filters=[])
    any_brand, _ = matching(brands=None)
    any_price, price_rows = matching(minimum=None, maximum=None)
    low, high = db.execute(
        any_price.with_only_columns(
            func.min(price_rows.c.price), func.max(price_rows.c.price)
        )
    ).one()
    any_stock, _ = matching(available=True)
    attributes = {}
    if category:

        def values(statement, names):
            ids = statement.with_only_columns(Product.id)
            return db.execute(
                select(
                    ProductAttribute.name,
                    ProductAttribute.value,
                    func.count(ProductAttribute.id),
                )
                .where(
                    ProductAttribute.product_id.in_(ids),
                    ProductAttribute.name.in_(names),
                )
                .group_by(ProductAttribute.name, ProductAttribute.value)
            ).all()

        spec = category_spec(category)
        rows = values(
            matching()[0], [name for name in spec.fields if name not in chosen]
        )
        for name in chosen:
            others = [
                entry for entry in filters["filters"] if entry.partition(":")[0] != name
            ]
            rows += values(matching(filters=others)[0], [name])
        for name, kind in spec.fields.items():
            found = [
                {"value": value, "count": count}
                for row_name, value, count in rows
                if row_name == name
            ]
            found.sort(
                key=(lambda row: Decimal(row["value"]))
                if kind == "number"
                else (lambda row: (-row["count"], row["value"]))
            )
            if found:
                attributes[name] = found[:24]
    return {
        "categories": tally(everywhere, Category.slug),
        "brands": tally(any_brand, Product.manufacturer)[:24],
        "attributes": attributes,
        "price": {
            "minimum": format(low, ".2f") if low is not None else None,
            "maximum": format(high, ".2f") if high is not None else None,
        },
        "in_stock": db.scalar(
            select(func.count()).select_from(
                any_stock.with_only_columns(Product.id).subquery()
            )
        ),
    }


def vocabulary(db: Session) -> set[str]:
    texts = [
        *db.scalars(
            select(Product.name).where(Product.status == "approved").limit(5000)
        ),
        *db.scalars(select(Category.name)),
        *db.scalars(select(Product.manufacturer).distinct().limit(1000)),
        *db.scalars(
            select(ProductAttribute.value)
            .where(~ProductAttribute.value.regexp_match("[0-9]"))
            .distinct()
            .limit(1000)
        ),
    ]
    return {
        word
        for value in texts
        if value
        for word in re.findall(r"[a-z]{3,}", value.lower())
    } | CATEGORY_WORDS.keys()


def recover_search(db: Session, search: str, filters: dict) -> dict | None:
    """Offer a corrected spelling, or the same words matched one at a time."""
    words = vocabulary(db)
    changed = False
    corrected = []
    for term in search_terms(search):
        lowered = term.lower()
        if any(lowered in word for word in words):
            corrected.append(term)
            continue
        close = get_close_matches(lowered, words, n=1, cutoff=0.72)
        corrected.append(close[0] if close else term)
        changed = changed or bool(close)

    def count(query, loose):
        statement, _ = catalogue_statement(
            db, search=query, **{**filters, "loose": loose}
        )
        return db.scalar(
            select(func.count()).select_from(
                statement.with_only_columns(Product.id).subquery()
            )
        )

    query = " ".join(corrected)
    if changed and (total := count(query, False)):
        return {"kind": "spelling", "query": query, "total": total}
    if len(corrected) > 1 and (total := count(query, True)):
        return {"kind": "partial", "query": query, "total": total}
    return None


def suggest(db: Session, search: str) -> dict:
    lowered = search.lower()
    categories = [
        {
            "slug": category.slug,
            "name": category.name,
            "domain": CATEGORIES[slug].domain,
        }
        for category in db.scalars(
            select(Category)
            .where(~Category.hidden, Category.slug.in_(CATEGORIES))
            .order_by(Category.name)
        )
        if (slug := category.slug)
        and (
            lowered in category.name.lower()
            or lowered in category.slug
            or named_category(lowered) == slug
        )
    ][:4]
    found = browse(
        db,
        search=search,
        page=1,
        size=6,
        sort="relevance",
        category=None,
        domain=None,
        minimum=None,
        maximum=None,
        available=False,
        filters=[],
    )
    return {
        "categories": categories,
        "products": [
            {
                key: item[key]
                for key in (
                    "slug",
                    "name",
                    "category",
                    "from_price",
                    "images",
                    "domain",
                )
            }
            for item in found["items"]
        ],
        "total": found["total"],
        "recovery": found["recovery"],
    }


def published(db: Session, slug: str) -> Product:
    product = db.scalar(
        select(Product).where(Product.slug == slug, Product.status == "approved")
    )
    if product is None:
        raise HTTPException(404, "Product not found")
    return product


def public_offers(db: Session, product_ids: list[UUID]) -> dict[UUID, list[dict]]:
    offers = defaultdict(list)
    for row in db.execute(
        offer_query()
        .where(
            Product.id.in_(product_ids),
            SellerListing.active,
            SellerListing.currency == "INR",
            SellerProfile.status == "approved",
        )
        .order_by(SellerListing.unit_price, SellerListing.id)
    ):
        offer = offer_view(row)
        offers[offer["product_id"]].append(
            {
                key: value
                for key, value in offer.items()
                if key not in {"on_hand", "reserved"}
            }
        )
    return offers


# What a shopper usually needs next to a product, in order.
GOES_WITH = {
    "processors": ("motherboards", "cooling-systems", "ram"),
    "graphics-cards": ("power-supplies", "monitors", "cabinets"),
    "motherboards": ("processors", "ram", "cabinets"),
    "ram": ("motherboards", "storage"),
    "storage": ("motherboards", "cabinets"),
    "power-supplies": ("graphics-cards", "cabinets"),
    "cabinets": ("motherboards", "cooling-systems", "power-supplies"),
    "cooling-systems": ("processors", "cabinets"),
    "monitors": ("peripherals", "tables", "lighting"),
    "peripherals": ("monitors", "tables"),
    "beds": ("wardrobes", "lighting", "rugs"),
    "sofas": ("tables", "rugs", "lighting"),
    "tables": ("chairs", "lighting", "monitors"),
    "chairs": ("tables", "rugs", "lighting"),
    "wardrobes": ("beds", "lighting"),
    "rugs": ("sofas", "chairs", "tables"),
    "lighting": ("tables", "shelves", "decorative-accessories"),
    "shelves": ("decorative-accessories", "lighting"),
    "decorative-accessories": ("shelves", "lighting"),
}


def related(db: Session, product: Product) -> dict:
    slug = db.scalar(select(Category.slug).where(Category.id == product.category_id))
    price_of = (
        select(func.min(SellerListing.unit_price))
        .join(ProductVariant, SellerListing.variant_id == ProductVariant.id)
        .where(ProductVariant.product_id == Product.id, SellerListing.active)
        .correlate(Product)
        .scalar_subquery()
    )
    current = db.scalar(select(price_of).where(Product.id == product.id))

    def nearest(category: str, count: int):
        return list(
            db.scalars(
                select(Product)
                .join(Category)
                .where(
                    Category.slug == category,
                    ~Category.hidden,
                    Product.status == "approved",
                    Product.id != product.id,
                    price_of.is_not(None),
                )
                .order_by(func.abs(price_of - (current or 0)), Product.id)
                .limit(count)
            )
        )

    return {
        "similar": storefront_views(db, nearest(slug, 4)),
        "goes_with": storefront_views(
            db, [item for name in GOES_WITH.get(slug, ()) for item in nearest(name, 2)]
        )[:4],
    }


def price_history(db: Session, product: Product) -> dict:
    rows = db.execute(
        select(
            SellerListing.id,
            SellerProfile.business_name,
            PriceSnapshot.created_at,
            PriceSnapshot.unit_price,
        )
        .join(SellerListing, PriceSnapshot.listing_id == SellerListing.id)
        .join(ProductVariant, SellerListing.variant_id == ProductVariant.id)
        .join(SellerProfile, SellerListing.seller_id == SellerProfile.id)
        .where(ProductVariant.product_id == product.id, SellerListing.active)
        .order_by(PriceSnapshot.created_at, PriceSnapshot.id)
        .limit(2000)
    ).all()
    series: dict[UUID, dict] = {}
    for listing_id, seller, at, unit_price in rows:
        series.setdefault(
            listing_id, {"listing_id": listing_id, "seller": seller, "points": []}
        )["points"].append({"at": at, "price": format(unit_price, ".2f")})
    prices = [row.unit_price for row in rows]
    return {
        "series": list(series.values()),
        "lowest": format(min(prices), ".2f") if prices else None,
        "highest": format(max(prices), ".2f") if prices else None,
        "since": rows[0].created_at if rows else None,
        "changes": len(rows) - len(series),
    }


def category_views(db: Session, *, include_hidden=False) -> list[dict]:
    """The supported categories with the names and visibility an admin chose."""
    rows = {row.slug: row for row in db.scalars(select(Category))}
    counts = dict(
        db.execute(
            select(Category.slug, func.count(Product.id))
            .join(Product, Product.category_id == Category.id)
            .where(Product.status == "approved")
            .group_by(Category.slug)
        ).all()
    )
    return [
        {
            "slug": slug,
            "name": rows[slug].name if slug in rows else spec.name,
            "domain": spec.domain,
            "fields": spec.fields,
            "optional_fields": optional_fields(slug, spec),
            "products": counts.get(slug, 0),
            "hidden": slug in rows and rows[slug].hidden,
        }
        for slug, spec in CATEGORIES.items()
        if include_hidden or slug not in rows or not rows[slug].hidden
    ]


def update_category(db: Session, slug: str, name: str, hidden: bool) -> UUID:
    key = category_id(db, slug)
    category = db.get(Category, key, with_for_update=True)
    category.name, category.hidden = name, hidden
    db.flush()
    return key
