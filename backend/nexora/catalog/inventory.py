from datetime import timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from nexora.catalog.models import Inventory, InventoryReservation, SellerListing


def reserved_quantity(listing_id):
    return (
        select(func.coalesce(func.sum(InventoryReservation.quantity), 0))
        .where(
            InventoryReservation.listing_id == listing_id,
            InventoryReservation.state == "active",
            InventoryReservation.expires_at > func.clock_timestamp(),
        )
        .correlate_except(InventoryReservation)
        .scalar_subquery()
    )


def lock_listings(db: Session, ids: list[UUID]) -> dict[UUID, SellerListing]:
    return {
        listing.id: listing
        for listing in db.scalars(
            select(SellerListing)
            .where(SellerListing.id.in_(ids))
            .order_by(SellerListing.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }


def lock_inventory(db: Session, ids: list[UUID]) -> dict[UUID, Inventory]:
    stocks = {
        stock.listing_id: stock
        for stock in db.scalars(
            select(Inventory)
            .where(Inventory.listing_id.in_(ids))
            .order_by(Inventory.listing_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }
    db.execute(
        update(InventoryReservation)
        .where(
            InventoryReservation.listing_id.in_(ids),
            InventoryReservation.state == "active",
            InventoryReservation.expires_at <= func.clock_timestamp(),
        )
        .values(state="expired")
    )
    return stocks


def adjust_stock(db: Session, listing_id: UUID, quantity: int) -> None:
    stock = lock_inventory(db, [listing_id]).get(listing_id)
    if stock is None:
        raise HTTPException(409, "This listing has no inventory record")
    if quantity < db.scalar(select(reserved_quantity(listing_id))):
        raise HTTPException(409, "Stock cannot be lower than the reserved quantity")
    stock.on_hand = quantity


def reserve_stock(db: Session, buyer_id: UUID, quantities: dict[UUID, int]):
    stocks = lock_inventory(db, list(quantities))
    now = db.scalar(select(func.clock_timestamp()))
    reservations = []
    for listing_id, quantity in sorted(quantities.items()):
        stock = stocks.get(listing_id)
        reserved = db.scalar(select(reserved_quantity(listing_id)))
        if quantity < 1 or stock is None or quantity > stock.on_hand - reserved:
            raise HTTPException(409, "A cart item no longer has enough stock")
        reservation = InventoryReservation(
            listing_id=listing_id,
            user_id=buyer_id,
            quantity=quantity,
            created_at=now,
            expires_at=now + timedelta(minutes=10),
        )
        reservations.append((stock, reservation))
        db.add(reservation)
    db.flush()
    return reservations


def settle_reservations(
    db: Session,
    reservations: list[tuple[Inventory, InventoryReservation]],
    *,
    consume: bool,
):
    now = db.scalar(select(func.clock_timestamp()))
    for stock, reservation in reservations:
        if reservation.state != "active":
            raise HTTPException(409, "Stock reservation is no longer active")
        if consume and (
            reservation.expires_at <= now or stock.on_hand < reservation.quantity
        ):
            raise HTTPException(409, "Stock reservation cannot be consumed")
        reservation.state = "consumed" if consume else "released"
        if consume:
            stock.on_hand -= reservation.quantity
