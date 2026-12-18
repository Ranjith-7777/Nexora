from collections import defaultdict
from decimal import Decimal
from hashlib import sha256
from json import dumps
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from nexora.catalog import service as catalog
from nexora.catalog.inventory import (
    lock_inventory,
    lock_listings,
    reserve_stock,
    settle_reservations,
)
from nexora.catalog.models import Product, ProductVariant, SellerListing
from nexora.commerce.models import (
    Cart,
    CartItem,
    Checkout,
    Order,
    OrderItem,
    Payment,
    Shipment,
)
from nexora.commerce.schemas import CheckoutInput, OrderAction
from nexora.identity.models import Address, SellerProfile, User
from nexora.identity.schemas import AddressView
from nexora.identity.service import audit


def fingerprint(value) -> str:
    return sha256(
        dumps(value, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def lock_cart(db: Session, buyer_id: UUID) -> Cart:
    db.execute(
        insert(Cart)
        .values(user_id=buyer_id)
        .on_conflict_do_nothing(index_elements=[Cart.user_id])
    )
    return db.scalar(select(Cart).where(Cart.user_id == buyer_id).with_for_update())


def lines_for_cart(db: Session, cart_id: UUID | None):
    if cart_id is None:
        return []
    statement = catalog.offer_query().join(
        CartItem, CartItem.listing_id == SellerListing.id
    )
    rows = db.execute(
        statement.add_columns(CartItem.quantity)
        .where(CartItem.cart_id == cart_id)
        .order_by(SellerListing.id)
    )
    lines = []
    for row in rows:
        view = catalog.offer_view(row[:-1])
        quantity = row[-1]
        unit_price = Decimal(view["unit_price"])
        can_buy = (
            view["active"]
            and view["published"]
            and view["currency"] == "INR"
            and view["available"] >= quantity
        )
        lines.append(
            {
                key: view[key]
                for key in (
                    "id",
                    "name",
                    "product_slug",
                    "seller",
                    "unit_price",
                    "delivery_days",
                    "available",
                    "sku",
                    "seller_id",
                )
            }
            | {
                "quantity": quantity,
                "subtotal": format(unit_price * quantity, ".2f"),
                "can_buy": can_buy,
            }
        )
    return lines


def cart_view(db: Session, buyer_id: UUID, cart_id: UUID | None = None):
    if cart_id is None:
        cart_id = db.scalar(select(Cart.id).where(Cart.user_id == buyer_id))
    lines = lines_for_cart(db, cart_id)
    subtotal = sum((Decimal(line["subtotal"]) for line in lines), Decimal("0.00"))
    return {
        "lines": lines,
        "currency": "INR",
        "subtotal": format(subtotal, ".2f"),
        "delivery_charge": "0.00",
        "tax": "0.00",
        "total": format(subtotal, ".2f"),
        "checkout_available": bool(lines) and all(line["can_buy"] for line in lines),
        "quote": fingerprint(
            [
                [
                    str(line["id"]),
                    line["quantity"],
                    line["unit_price"],
                    line["delivery_days"],
                ]
                for line in lines
            ]
        ),
    }


def set_quantity(db: Session, buyer_id: UUID, listing_id: UUID, quantity: int):
    cart = lock_cart(db, buyer_id)
    row = db.execute(
        catalog.offer_query().where(SellerListing.id == listing_id)
    ).one_or_none()
    if row is None:
        raise HTTPException(404, "Listing not found")
    offer = catalog.offer_view(row)
    if not offer["published"] or not offer["active"] or offer["currency"] != "INR":
        raise HTTPException(409, "Listing is unavailable")
    if quantity > offer["available"]:
        raise HTTPException(409, "Requested quantity exceeds available stock")
    db.execute(
        insert(CartItem)
        .values(cart_id=cart.id, listing_id=listing_id, quantity=quantity)
        .on_conflict_do_update(
            index_elements=[CartItem.cart_id, CartItem.listing_id],
            set_={"quantity": quantity},
        )
    )
    return cart_view(db, buyer_id, cart.id)


def remove_item(db: Session, buyer_id: UUID, listing_id: UUID):
    cart = lock_cart(db, buyer_id)
    db.execute(
        delete(CartItem).where(
            CartItem.cart_id == cart.id, CartItem.listing_id == listing_id
        )
    )
    return cart_view(db, buyer_id, cart.id)


def checkout_result(db: Session, checkout: Checkout):
    orders = list(
        db.scalars(
            select(Order.id).where(Order.checkout_id == checkout.id).order_by(Order.id)
        )
    )
    return {"id": checkout.id, "status": checkout.status, "order_ids": orders}


def checkout_cart(db: Session, buyer_id: UUID, data: CheckoutInput):
    return checkout_allocations(db, buyer_id, data)


def checkout_request_hash(data, scope=None):
    payload = data.model_dump(mode="json", exclude={"idempotency_key"})
    if scope is not None:
        payload["mission_approval"] = scope
    return fingerprint(payload)


def checkout_allocations(
    db: Session,
    buyer_id: UUID,
    data: CheckoutInput,
    *,
    approved_lines=None,
    approval_scope=None,
    spend_limit=None,
    max_days=None,
):
    db.execute(select(User.id).where(User.id == buyer_id).with_for_update()).one()
    cart = lock_cart(db, buyer_id) if approved_lines is None else None
    request_hash = checkout_request_hash(data, approval_scope)
    previous = db.scalar(
        select(Checkout).where(
            Checkout.buyer_id == buyer_id,
            Checkout.idempotency_key == data.idempotency_key,
        )
    )
    if previous is not None:
        if previous.request_hash != request_hash:
            raise HTTPException(
                409, "Idempotency key was used for a different checkout"
            )
        return checkout_result(db, previous)

    address = db.scalar(
        select(Address)
        .where(Address.id == data.address_id, Address.user_id == buyer_id)
        .with_for_update(read=True)
    )
    if address is None:
        raise HTTPException(404, "Delivery address not found")
    listing_ids = (
        list(db.scalars(select(CartItem.listing_id).where(CartItem.cart_id == cart.id)))
        if cart is not None
        else [UUID(line["listing_id"]) for line in approved_lines]
    )
    lock_listings(db, listing_ids)
    product_ids = (
        select(Product.id)
        .join_from(Product, ProductVariant)
        .join_from(ProductVariant, SellerListing)
        .where(SellerListing.id.in_(listing_ids))
    )
    db.execute(
        select(Product.id)
        .where(Product.id.in_(product_ids))
        .order_by(Product.id)
        .with_for_update(read=True)
    ).all()
    if cart is not None:
        view = cart_view(db, buyer_id, cart.id)
    else:
        approved = {UUID(line["listing_id"]): line for line in approved_lines}
        lines = []
        for row in db.execute(
            catalog.offer_query()
            .where(
                SellerListing.id.in_(listing_ids), SellerProfile.status == "approved"
            )
            .order_by(SellerListing.id)
        ):
            offer = catalog.offer_view(row)
            planned = approved[offer["id"]]
            quantity = planned["quantity"]
            if (
                offer["unit_price"] != planned["unit_price"]
                or offer["delivery_days"] != planned["delivery_days"]
                or offer["delivery_days"] > max_days
                or not offer["active"]
                or not offer["published"]
                or offer["currency"] != "INR"
                or offer["available"] < quantity
            ):
                raise HTTPException(
                    409,
                    "An approved mission offer changed. Generate and approve a new plan.",
                )
            lines.append(
                {
                    **offer,
                    "quantity": quantity,
                    "subtotal": format(Decimal(offer["unit_price"]) * quantity, ".2f"),
                }
            )
        if not lines or len(lines) != len(approved):
            raise HTTPException(409, "An approved mission offer is no longer available")
        if sum(Decimal(line["subtotal"]) for line in lines) > spend_limit:
            raise HTTPException(
                409, "The approved bundle exceeds the remaining mission budget"
            )
        view = {"lines": lines, "quote": data.quote, "checkout_available": True}
    if view["quote"] != data.quote:
        raise HTTPException(
            409,
            "Cart prices, quantities, or delivery estimates changed. Review the current total.",
        )
    if not view["checkout_available"]:
        raise HTTPException(409, "Cart is empty or contains unavailable stock")

    reservations = reserve_stock(
        db, buyer_id, {line["id"]: line["quantity"] for line in view["lines"]}
    )
    checkout = Checkout(
        buyer_id=buyer_id,
        idempotency_key=data.idempotency_key,
        request_hash=request_hash,
    )
    db.add(checkout)
    db.flush()
    if data.simulation == "failure":
        settle_reservations(db, reservations, consume=False)
        checkout.status = "declined"
        return checkout_result(db, checkout)

    grouped = defaultdict(list)
    for line in view["lines"]:
        grouped[line["seller_id"]].append(line)
    shipping_address = AddressView.model_validate(address).model_dump(
        mode="json", exclude={"id"}
    )
    for seller_id, lines in grouped.items():
        order = Order(
            buyer_id=buyer_id,
            seller_id=seller_id,
            currency="INR",
            status="confirmed",
            shipping_address=shipping_address,
            checkout_id=checkout.id,
            delivery_days=max(line["delivery_days"] for line in lines),
        )
        db.add(order)
        db.flush()
        db.add_all(
            OrderItem(
                order_id=order.id,
                listing_id=line["id"],
                seller_id=seller_id,
                currency="INR",
                product_name=line["name"],
                variant_sku=line["sku"],
                quantity=line["quantity"],
                unit_price=Decimal(line["unit_price"]),
            )
            for line in lines
        )
        db.add(
            Payment(
                order_id=order.id,
                currency="INR",
                status="succeeded",
                reference=f"SIM-{order.id}",
                amount=sum(Decimal(line["subtotal"]) for line in lines),
            )
        )
        db.add(Shipment(order_id=order.id))
    settle_reservations(db, reservations, consume=True)
    checkout.status = "succeeded"
    if cart is not None:
        db.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
    audit(db, "checkout.succeeded", buyer_id, checkout.id)
    return checkout_result(db, checkout)


def find_order(
    db: Session,
    order_id: UUID,
    *,
    buyer_id: UUID | None = None,
    seller_id: UUID | None = None,
    lock: bool = False,
):
    filters = [Order.id == order_id]
    if buyer_id is not None:
        filters.append(Order.buyer_id == buyer_id)
    if seller_id is not None:
        filters.append(Order.seller_id == seller_id)
    if lock:
        from nexora.missions.models import Mission, Purchase

        mission_id = db.scalar(
            select(Mission.id)
            .join(Purchase, Purchase.mission_id == Mission.id)
            .join(Order, Order.checkout_id == Purchase.checkout_id)
            .where(*filters)
        )
        if mission_id is not None:
            db.execute(
                select(Mission.id).where(Mission.id == mission_id).with_for_update()
            ).one()
    statement = select(Order).where(*filters)
    order = db.scalar(statement.with_for_update() if lock else statement)
    if order is None:
        raise HTTPException(404, "Order not found")
    return order


def order_views(db: Session, orders: list[Order]):
    ids = [order.id for order in orders]
    items = defaultdict(list)
    for item in db.scalars(
        select(OrderItem).where(OrderItem.order_id.in_(ids)).order_by(OrderItem.id)
    ):
        items[item.order_id].append(
            {
                "name": item.product_name,
                "sku": item.variant_sku,
                "quantity": item.quantity,
                "unit_price": format(item.unit_price, ".2f"),
                "subtotal": format(item.unit_price * item.quantity, ".2f"),
            }
        )
    shipments = defaultdict(list)
    for shipment in db.scalars(
        select(Shipment).where(Shipment.order_id.in_(ids)).order_by(Shipment.created_at)
    ):
        shipments[shipment.order_id].append(
            {
                "carrier": shipment.carrier,
                "tracking_number": shipment.tracking_number,
                "status": shipment.status,
            }
        )
    payments = defaultdict(list)
    for payment in db.scalars(
        select(Payment).where(Payment.order_id.in_(ids)).order_by(Payment.created_at)
    ):
        payments[payment.order_id].append(
            {
                "status": payment.status,
                "amount": format(payment.amount, ".2f"),
                "reference": payment.reference,
                "provider": payment.provider,
            }
        )
    sellers = dict(
        db.execute(
            select(SellerProfile.id, SellerProfile.business_name).where(
                SellerProfile.id.in_([order.seller_id for order in orders])
            )
        ).all()
    )
    return [
        {
            "id": order.id,
            "status": order.status,
            "checkout_id": order.checkout_id,
            "seller": sellers[order.seller_id],
            "created_at": order.created_at,
            "currency": order.currency,
            "delivery_days": order.delivery_days,
            "shipping_address": order.shipping_address,
            "items": items[order.id],
            "shipments": shipments[order.id],
            "payments": payments[order.id],
            "total": format(
                sum(
                    (Decimal(item["subtotal"]) for item in items[order.id]), Decimal(0)
                ),
                ".2f",
            ),
        }
        for order in orders
    ]


def transition(db: Session, order: Order, data: OrderAction, actor: UUID):
    shipments = list(db.scalars(select(Shipment).where(Shipment.order_id == order.id)))
    if data.action == "cancel" and order.status == "confirmed":
        items = list(
            db.scalars(select(OrderItem).where(OrderItem.order_id == order.id))
        )
        ids = list({item.listing_id for item in items})
        lock_listings(db, ids)
        stocks = lock_inventory(db, ids)
        if stocks.keys() != set(ids):
            raise HTTPException(409, "Order inventory record is missing")
        for item in items:
            stocks[item.listing_id].on_hand += item.quantity
        for payment in db.scalars(
            select(Payment).where(
                Payment.order_id == order.id, Payment.status == "succeeded"
            )
        ):
            payment.status = "reversed"
        for shipment in shipments:
            shipment.status = "cancelled"
        order.status = "cancelled"
    elif data.action == "ship" and order.status == "confirmed" and len(shipments) == 1:
        try:
            with db.begin_nested():
                shipments[0].carrier = data.carrier
                shipments[0].tracking_number = data.tracking_number
                shipments[0].status = "shipped"
                order.status = "shipped"
                db.flush()
        except IntegrityError:
            raise HTTPException(
                409, "This carrier tracking number is already in use"
            ) from None
    elif data.action == "deliver" and order.status == "shipped" and len(shipments) == 1:
        shipments[0].status = "delivered"
        order.status = "fulfilled"
    else:
        raise HTTPException(409, "Order cannot make this status transition")
    audit(db, f"order.{data.action}", actor, order.id)
    db.flush()
    from nexora.missions.service import observe_order

    observe_order(db, order)
    return order_views(db, [order])[0]
