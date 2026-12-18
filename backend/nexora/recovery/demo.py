"""Explicit development-only disruption injection for synthetic listings."""

from fastapi import HTTPException
from sqlalchemy import select

from nexora.catalog.inventory import adjust_stock
from nexora.catalog.models import Product, ProductVariant, SellerListing


def inject(db, listing_id, scenario):
    listing = db.scalar(
        select(SellerListing)
        .join(ProductVariant)
        .join(Product)
        .where(SellerListing.id == listing_id, Product.synthetic)
        .with_for_update(of=SellerListing)
    )
    if not listing:
        raise HTTPException(404, "Synthetic demonstration listing not found")
    if scenario == "out_of_stock":
        adjust_stock(db, listing.id, 0)
    elif scenario == "price_increase":
        listing.unit_price *= 2
    elif scenario == "delivery_delay":
        listing.delivery_days = 60
    db.flush()
    return {"listing_id": listing.id, "scenario": scenario, "simulated_demo": True}
