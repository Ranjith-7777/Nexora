from collections import defaultdict
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select, update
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
from nexora.catalog.models import (
    InventoryReservation,
    Product,
    ProductVariant,
    SellerListing,
)
from nexora.commerce import pricing
from nexora.commerce.models import (
    Cart,
    CartItem,
    Checkout,
    CheckoutHold,
    Order,
    OrderEvent,
    OrderItem,
    Payment,
    Promotion,
    PromotionRedemption,
    Refund,
    ReturnRequest,
    SavedLine,
    Shipment,
)
from nexora.commerce.pricing import fingerprint, money
from nexora.commerce.schemas import CheckoutInput, OrderAction
from nexora.identity.models import Address, SellerProfile, User
from nexora.identity.schemas import AddressView
from nexora.identity.service import audit


def lock_cart(db: Session, buyer_id: UUID) -> Cart:
    db.execute(
        insert(Cart)
        .values(user_id=buyer_id)
        .on_conflict_do_nothing(index_elements=[Cart.user_id])
    )
    return db.scalar(select(Cart).where(Cart.user_id == buyer_id).with_for_update())


def cart_quantities(db: Session, cart_id: UUID | None, only=None) -> dict[UUID, int]:
    if cart_id is None:
        return {}
    statement = select(CartItem.listing_id, CartItem.quantity).where(
        CartItem.cart_id == cart_id
    )
    if only:
        statement = statement.where(CartItem.listing_id.in_(only))
    return dict(db.execute(statement).all())


def cart_view(
    db: Session,
    buyer_id: UUID,
    cart_id: UUID | None = None,
    *,
    only=None,
    delivery: str = "standard",
    promo_code: str | None = None,
    pin: str | None = None,
    lock_promotion: bool = False,
):
    if cart_id is None:
        cart_id = db.scalar(select(Cart.id).where(Cart.user_id == buyer_id))
    view = pricing.price(
        db,
        cart_quantities(db, cart_id, only),
        buyer_id=buyer_id,
        delivery=delivery,
        promo_code=promo_code,
        pin=pin,
        lock_promotion=lock_promotion,
    )
    saved = (
        dict(
            db.execute(
                select(SavedLine.listing_id, SavedLine.quantity).where(
                    SavedLine.cart_id == cart_id
                )
            ).all()
        )
        if cart_id
        else {}
    )
    return {**view, "saved": pricing.line_views(db, saved)}


def buyable_offer(db: Session, listing_id: UUID) -> dict:
    row = db.execute(
        catalog.offer_query().where(SellerListing.id == listing_id)
    ).one_or_none()
    if row is None:
        raise HTTPException(404, "Listing not found")
    offer = catalog.offer_view(row)
    if not offer["published"] or not offer["active"] or offer["currency"] != "INR":
        raise HTTPException(409, "Listing is unavailable")
    return offer


def write_quantity(db: Session, cart: Cart, listing_id: UUID, quantity: int) -> None:
    db.execute(
        insert(CartItem)
        .values(cart_id=cart.id, listing_id=listing_id, quantity=quantity)
        .on_conflict_do_update(
            index_elements=[CartItem.cart_id, CartItem.listing_id],
            set_={"quantity": quantity},
        )
    )


def set_quantity(db: Session, buyer_id: UUID, listing_id: UUID, quantity: int):
    cart = lock_cart(db, buyer_id)
    offer = buyable_offer(db, listing_id)
    if quantity > offer["available"]:
        raise HTTPException(409, "Requested quantity exceeds available stock")
    write_quantity(db, cart, listing_id, quantity)
    return cart_view(db, buyer_id, cart.id)


def add_item(db: Session, buyer_id: UUID, listing_id: UUID, quantity: int):
    """Add to whatever is already in the cart, unlike ``set_quantity``."""
    cart = lock_cart(db, buyer_id)
    offer = buyable_offer(db, listing_id)
    held = cart_quantities(db, cart.id, [listing_id]).get(listing_id, 0)
    if held + quantity > min(offer["available"], 999):
        raise HTTPException(
            409,
            f"Only {offer['available']} available and {held} already in your cart"
            if held
            else "Requested quantity exceeds available stock",
        )
    write_quantity(db, cart, listing_id, held + quantity)
    db.execute(
        delete(SavedLine).where(
            SavedLine.cart_id == cart.id, SavedLine.listing_id == listing_id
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


def save_for_later(db: Session, buyer_id: UUID, listing_id: UUID):
    cart = lock_cart(db, buyer_id)
    quantity = db.scalar(
        delete(CartItem)
        .where(CartItem.cart_id == cart.id, CartItem.listing_id == listing_id)
        .returning(CartItem.quantity)
    )
    if quantity is None:
        raise HTTPException(404, "This item is not in your cart")
    db.execute(
        insert(SavedLine)
        .values(cart_id=cart.id, listing_id=listing_id, quantity=quantity)
        .on_conflict_do_update(
            index_elements=[SavedLine.cart_id, SavedLine.listing_id],
            set_={"quantity": quantity},
        )
    )
    return cart_view(db, buyer_id, cart.id)


def remove_saved(db: Session, buyer_id: UUID, listing_id: UUID):
    cart = lock_cart(db, buyer_id)
    db.execute(
        delete(SavedLine).where(
            SavedLine.cart_id == cart.id, SavedLine.listing_id == listing_id
        )
    )
    return cart_view(db, buyer_id, cart.id)


def fill_cart(db: Session, buyer_id: UUID, wanted: dict[UUID, int]) -> dict:
    """Bring lines into the cart, keeping the larger quantity and real stock.

    Running it twice with the same lines changes nothing, so a retried merge
    cannot double an order.
    """
    cart = lock_cart(db, buyer_id)
    held = cart_quantities(db, cart.id)
    offers = {
        line["id"]: line
        for line in pricing.line_views(db, {key: 1 for key in wanted})
        if line["can_buy"]
    }
    changes = []
    for listing_id, quantity in wanted.items():
        offer = offers.get(listing_id)
        if offer is None:
            changes.append({"listing_id": listing_id, "result": "unavailable"})
            continue
        target = min(max(quantity, held.get(listing_id, 0)), offer["available"], 999)
        if target < quantity:
            changes.append(
                {
                    "listing_id": listing_id,
                    "name": offer["name"],
                    "result": "reduced",
                    "quantity": target,
                }
            )
        write_quantity(db, cart, listing_id, target)
    return {"cart": cart_view(db, buyer_id, cart.id), "changes": changes}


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
    # Options left at their defaults stay out of the hash, so requests made
    # before an option existed still replay.
    payload = data.model_dump(
        mode="json", exclude={"idempotency_key"}, exclude_defaults=True
    )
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
        list(cart_quantities(db, cart.id, data.only))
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
        view = cart_view(
            db,
            buyer_id,
            cart.id,
            only=data.only,
            delivery=data.delivery,
            promo_code=data.promo_code,
            pin=address.postal_code if address.country_code == "IN" else None,
            lock_promotion=True,
        )
        blocked = [
            group["seller"] for group in view["groups"] if group["serviceable"] is False
        ]
        if blocked:
            raise HTTPException(
                409,
                f"{', '.join(blocked)} does not deliver to PIN {address.postal_code}.",
            )
        if view["promotion"] and view["promotion"]["problem"]:
            raise HTTPException(409, view["promotion"]["problem"])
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
                    "A price or delivery time in this plan changed. Make a new plan and approve it.",
                )
            lines.append(
                {
                    **offer,
                    "quantity": quantity,
                    "subtotal": format(Decimal(offer["unit_price"]) * quantity, ".2f"),
                }
            )
        if not lines or len(lines) != len(approved):
            raise HTTPException(409, "Something in this plan is no longer available")
        if sum(Decimal(line["subtotal"]) for line in lines) > spend_limit:
            raise HTTPException(
                409, "This plan now costs more than what is left of the budget"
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
    if data.simulation in {"failure", "cancelled"}:
        settle_reservations(db, reservations, consume=False)
        checkout.status = "declined" if data.simulation == "failure" else "cancelled"
        return checkout_result(db, checkout)

    waiting = data.simulation == "delayed"
    grouped = defaultdict(list)
    for line in view["lines"]:
        grouped[line["seller_id"]].append(line)
    subtotals = [
        sum((Decimal(line["subtotal"]) for line in lines), Decimal(0))
        for lines in grouped.values()
    ]
    discount = Decimal(view.get("discount", "0"))
    discounts = pricing.share(discount, subtotals)
    terms = pricing.policies(db, grouped)
    delivery = {group["seller_id"]: group for group in view.get("groups", [])}
    shipping_address = AddressView.model_validate(address).model_dump(
        mode="json", exclude={"id"}
    )
    for (seller_id, lines), subtotal, reduction in zip(
        grouped.items(), subtotals, discounts, strict=True
    ):
        group = delivery.get(seller_id, {})
        charge = Decimal(group.get("delivery_charge", "0"))
        order = Order(
            buyer_id=buyer_id,
            seller_id=seller_id,
            currency="INR",
            status="pending" if waiting else "confirmed",
            shipping_address=shipping_address,
            checkout_id=checkout.id,
            delivery_days=group.get("delivery_days")
            or max(line["delivery_days"] for line in lines),
            delivery_option=group.get("delivery", "standard"),
            delivery_charge=charge,
            discount=reduction,
            return_days=terms[seller_id].return_days if seller_id in terms else None,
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
                status="pending" if waiting else "succeeded",
                reference=f"SIM-{order.id}",
                amount=subtotal - reduction + charge,
            )
        )
        db.add(Shipment(order_id=order.id))
        record(db, order.id, "payment_pending" if waiting else "placed", "customer")
    if view.get("promotion"):
        db.add(
            PromotionRedemption(
                promotion_id=db.scalar(
                    select(Promotion.id).where(
                        Promotion.code == view["promotion"]["code"]
                    )
                ),
                checkout_id=checkout.id,
                buyer_id=buyer_id,
                discount=discount,
            )
        )
    if waiting:
        db.add_all(
            CheckoutHold(checkout_id=checkout.id, reservation_id=reservation.id)
            for _, reservation in reservations
        )
    else:
        settle_reservations(db, reservations, consume=True)
        checkout.status = "succeeded"
    if cart is not None:
        db.execute(
            delete(CartItem).where(
                CartItem.cart_id == cart.id, CartItem.listing_id.in_(listing_ids)
            )
        )
    if not waiting:
        audit(db, "checkout.succeeded", buyer_id, checkout.id)
    return checkout_result(db, checkout)


def record(db: Session, order_id: UUID, kind: str, actor: str, note=None) -> None:
    db.add(OrderEvent(order_id=order_id, kind=kind, actor=actor, note=note))


def settle_payment(db: Session, buyer_id: UUID, checkout_id: UUID, succeeded: bool):
    """Apply a payment result that arrived after checkout.

    The first result wins. A repeated or contradictory callback returns the
    outcome already stored.
    """
    db.execute(select(User.id).where(User.id == buyer_id).with_for_update()).one()
    checkout = db.scalar(
        select(Checkout)
        .where(Checkout.id == checkout_id, Checkout.buyer_id == buyer_id)
        .with_for_update()
    )
    if checkout is None:
        raise HTTPException(404, "Checkout not found")
    if checkout.status != "pending":
        return checkout_result(db, checkout)
    orders = list(
        db.scalars(
            select(Order)
            .where(Order.checkout_id == checkout.id)
            .order_by(Order.id)
            .with_for_update()
        )
    )
    items = list(
        db.scalars(
            select(OrderItem).where(OrderItem.order_id.in_([o.id for o in orders]))
        )
    )
    quantities: dict[UUID, int] = defaultdict(int)
    for item in items:
        quantities[item.listing_id] += item.quantity
    lock_listings(db, list(quantities))
    stocks = lock_inventory(db, list(quantities))
    held = list(
        db.scalars(
            select(InventoryReservation)
            .join(CheckoutHold, CheckoutHold.reservation_id == InventoryReservation.id)
            .where(CheckoutHold.checkout_id == checkout.id)
            .order_by(InventoryReservation.listing_id)
            .execution_options(populate_existing=True)
        )
    )
    active = [(stocks[r.listing_id], r) for r in held if r.state == "active"]
    problem = None
    if succeeded and len(active) != len(quantities):
        # The hold ran out before the result came. Take the stock again if it
        # is still there; otherwise give the money back.
        settle_reservations(db, active, consume=False)
        try:
            with db.begin_nested():
                active = reserve_stock(db, buyer_id, dict(quantities))
        except HTTPException:
            active, succeeded = [], False
            problem = "Stock ran out while the payment was pending."
    settle_reservations(db, active, consume=succeeded)
    captured = problem is not None
    for payment in db.scalars(
        select(Payment).where(Payment.order_id.in_([order.id for order in orders]))
    ):
        payment.status = (
            "succeeded" if succeeded else "reversed" if captured else "failed"
        )
    for order in orders:
        order.status = "confirmed" if succeeded else "cancelled"
        record(
            db,
            order.id,
            "placed" if succeeded else "payment_failed",
            "system",
            problem,
        )
    if not succeeded:
        db.execute(
            update(Shipment)
            .where(Shipment.order_id.in_([order.id for order in orders]))
            .values(status="cancelled")
        )
        db.execute(
            delete(PromotionRedemption).where(
                PromotionRedemption.checkout_id == checkout.id
            )
        )
        fill_cart(db, buyer_id, dict(quantities))
    checkout.status = "succeeded" if succeeded else "declined"
    audit(db, f"checkout.{checkout.status}", buyer_id, checkout.id)
    db.flush()
    return checkout_result(db, checkout)


def reorder(db: Session, buyer_id: UUID, order: Order) -> dict:
    return fill_cart(
        db,
        buyer_id,
        dict(
            db.execute(
                select(OrderItem.listing_id, OrderItem.quantity).where(
                    OrderItem.order_id == order.id
                )
            ).all()
        ),
    )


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
    products = {
        listing: (slug, product)
        for listing, slug, product in db.execute(
            select(SellerListing.id, Product.slug, Product.id)
            .join(ProductVariant, SellerListing.variant_id == ProductVariant.id)
            .join(Product, ProductVariant.product_id == Product.id)
            .where(
                SellerListing.id.in_(
                    select(OrderItem.listing_id).where(OrderItem.order_id.in_(ids))
                )
            )
        )
    }
    items = defaultdict(list)
    for item in db.scalars(
        select(OrderItem).where(OrderItem.order_id.in_(ids)).order_by(OrderItem.id)
    ):
        slug, product_id = products.get(item.listing_id, (None, None))
        items[item.order_id].append(
            {
                "id": item.id,
                "listing_id": item.listing_id,
                "product_id": product_id,
                "product_slug": slug,
                "name": item.product_name,
                "sku": item.variant_sku,
                "quantity": item.quantity,
                "unit_price": money(item.unit_price),
                "subtotal": money(item.unit_price * item.quantity),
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
                "amount": money(payment.amount),
                "reference": payment.reference,
                "provider": payment.provider,
            }
        )
    events = defaultdict(list)
    delivered = {}
    for event in db.scalars(
        select(OrderEvent)
        .where(OrderEvent.order_id.in_(ids))
        .order_by(OrderEvent.created_at, OrderEvent.id)
    ):
        events[event.order_id].append(
            {
                "kind": event.kind,
                "actor": event.actor,
                "note": event.note,
                "at": event.created_at,
            }
        )
        if event.kind == "delivered":
            delivered[event.order_id] = event.created_at
    refunds = dict(
        db.execute(
            select(Refund.return_id, Refund.reference)
            .join(ReturnRequest, Refund.return_id == ReturnRequest.id)
            .where(ReturnRequest.order_id.in_(ids))
        ).all()
    )
    returns = defaultdict(list)
    for request in db.scalars(
        select(ReturnRequest)
        .where(ReturnRequest.order_id.in_(ids))
        .order_by(ReturnRequest.created_at, ReturnRequest.id)
    ):
        returns[request.order_id].append(return_view(request, refunds.get(request.id)))
    sellers = dict(
        db.execute(
            select(SellerProfile.id, SellerProfile.business_name).where(
                SellerProfile.id.in_([order.seller_id for order in orders])
            )
        ).all()
    )
    views = []
    for order in orders:
        subtotal = sum(
            (Decimal(item["subtotal"]) for item in items[order.id]), Decimal(0)
        )
        closes = (
            delivered[order.id] + timedelta(days=order.return_days)
            if order.id in delivered and order.return_days
            else None
        )
        views.append(
            {
                "id": order.id,
                "status": order.status,
                "checkout_id": order.checkout_id,
                "seller_id": order.seller_id,
                "seller": sellers[order.seller_id],
                "created_at": order.created_at,
                "currency": order.currency,
                "delivery_days": order.delivery_days,
                "delivery_option": order.delivery_option,
                "shipping_address": order.shipping_address,
                "items": items[order.id],
                "shipments": shipments[order.id],
                "payments": payments[order.id],
                "events": events[order.id],
                "returns": returns[order.id],
                "return_days": order.return_days,
                "return_closes_at": closes,
                "subtotal": money(subtotal),
                "discount": money(order.discount),
                "delivery_charge": money(order.delivery_charge),
                "total": money(subtotal - order.discount + order.delivery_charge),
            }
        )
    return views


def return_view(request: ReturnRequest, refund_reference: str | None = None):
    return {
        "id": request.id,
        "order_id": request.order_id,
        "order_item_id": request.order_item_id,
        "kind": request.kind,
        "status": request.status,
        "quantity": request.quantity,
        "reason": request.reason,
        "details": request.details,
        "resolution": request.resolution,
        "refund_amount": money(request.refund_amount),
        "refund_reference": refund_reference,
        "created_at": request.created_at,
    }


def restock(db: Session, quantities: dict[UUID, int]) -> None:
    lock_listings(db, list(quantities))
    stocks = lock_inventory(db, list(quantities))
    if stocks.keys() != quantities.keys():
        raise HTTPException(409, "Order inventory record is missing")
    for listing_id, quantity in quantities.items():
        stocks[listing_id].on_hand += quantity
    from nexora.engagement.service import evaluate_listings

    db.flush()
    evaluate_listings(db, list(quantities))


def transition(
    db: Session, order: Order, data: OrderAction, actor: UUID, role: str = "seller"
):
    if data.action == "cancel" and order.status == "pending":
        settle_payment(db, order.buyer_id, order.checkout_id, succeeded=False)
        return order_views(db, [order])[0]
    shipments = list(db.scalars(select(Shipment).where(Shipment.order_id == order.id)))
    if data.action == "cancel" and order.status == "confirmed":
        items = list(
            db.scalars(select(OrderItem).where(OrderItem.order_id == order.id))
        )
        quantities: dict[UUID, int] = defaultdict(int)
        for item in items:
            quantities[item.listing_id] += item.quantity
        restock(db, quantities)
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
    kind = {"ship": "shipped", "deliver": "delivered", "cancel": "cancelled"}
    record(
        db,
        order.id,
        kind[data.action],
        role,
        f"{data.carrier} · {data.tracking_number}" if data.action == "ship" else None,
    )
    db.flush()
    if role != "customer":
        from nexora.engagement.service import notify

        notify(
            db,
            order.buyer_id,
            "orders",
            f"Order {str(order.id)[:8].upper()} {kind[data.action]}",
            "Open the order for its items and timeline.",
            f"/orders/{order.id}",
        )
    from nexora.missions.service import observe_order

    observe_order(db, order)
    return order_views(db, [order])[0]
