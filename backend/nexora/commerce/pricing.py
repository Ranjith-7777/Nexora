"""Turns cart lines into a total. Every amount the shopper sees is computed here."""

from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal
from hashlib import sha256
from json import dumps
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexora.catalog import service as catalog
from nexora.catalog.models import ProductImage, SellerListing
from nexora.commerce.models import Promotion, PromotionRedemption, SellerPolicy

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
LINE_FIELDS = (
    "id",
    "name",
    "product_id",
    "product_slug",
    "seller",
    "unit_price",
    "delivery_days",
    "available",
    "sku",
    "seller_id",
)


def fingerprint(value) -> str:
    return sha256(
        dumps(value, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def money(value: Decimal) -> str:
    return format(value, ".2f")


def line_views(db: Session, quantities: dict[UUID, int]) -> list[dict]:
    """Price each listing now. Listings that no longer exist are left out."""
    if not quantities:
        return []
    rows = db.execute(
        catalog.offer_query()
        .where(SellerListing.id.in_(quantities))
        .order_by(SellerListing.id)
    ).all()
    lines = []
    for row in rows:
        view = catalog.offer_view(row)
        quantity = quantities[view["id"]]
        lines.append(
            {key: view[key] for key in LINE_FIELDS}
            | {
                "quantity": quantity,
                "subtotal": money(Decimal(view["unit_price"]) * quantity),
                "can_buy": view["active"]
                and view["published"]
                and view["currency"] == "INR"
                and view["available"] >= quantity,
            }
        )
    images = dict(
        db.execute(
            select(ProductImage.product_id, ProductImage.url).where(
                ProductImage.product_id.in_([line["product_id"] for line in lines]),
                ProductImage.position == 0,
            )
        ).all()
    )
    categories = catalog.category_slugs(db, [line["product_id"] for line in lines])
    for line in lines:
        line["image"] = images.get(line["product_id"])
        line["category"] = categories.get(line["product_id"])
    return lines


def policies(db: Session, seller_ids) -> dict[UUID, SellerPolicy]:
    return {
        policy.seller_id: policy
        for policy in db.scalars(
            select(SellerPolicy).where(SellerPolicy.seller_id.in_(set(seller_ids)))
        )
    }


def serviceable(policy: SellerPolicy | None, pin: str | None) -> bool | None:
    """None means the seller has not published where they deliver."""
    if policy is None or policy.pin_prefixes is None or not pin:
        return None
    return any(pin.startswith(prefix) for prefix in policy.pin_prefixes)


def find_promotion(
    db: Session, code: str, buyer_id: UUID | None, subtotal: Decimal, *, lock=False
) -> tuple[Promotion | None, str | None]:
    """Return a usable promotion, or the reason it cannot be used."""
    statement = select(Promotion).where(Promotion.code == code)
    promotion = db.scalar(statement.with_for_update() if lock else statement)
    now = db.scalar(select(func.now()))
    if promotion is None or not promotion.active or now < promotion.starts_at:
        return None, "This promotion code is not valid."
    if now >= promotion.ends_at:
        return None, "This promotion has ended."
    if subtotal < promotion.minimum_subtotal:
        return (
            None,
            f"This code needs a subtotal of ₹{promotion.minimum_subtotal:,.2f} or more.",
        )
    used = select(func.count()).where(PromotionRedemption.promotion_id == promotion.id)
    if (
        promotion.max_redemptions is not None
        and db.scalar(used) >= promotion.max_redemptions
    ):
        return None, "This promotion has been fully used."
    if (
        buyer_id is not None
        and db.scalar(used.where(PromotionRedemption.buyer_id == buyer_id))
        >= promotion.per_customer
    ):
        return None, "You have already used this promotion."
    return promotion, None


def discount_for(promotion: Promotion, subtotal: Decimal) -> Decimal:
    value = (
        subtotal * promotion.percent / 100
        if promotion.percent is not None
        else promotion.amount
    )
    return min(value.quantize(CENT, ROUND_HALF_UP), subtotal)


def share(total: Decimal, parts: list[Decimal]) -> list[Decimal]:
    """Split an amount in proportion to the parts, to the paisa."""
    whole = sum(parts, ZERO)
    if not whole:
        return [ZERO for _ in parts]
    shares = [(total * part / whole).quantize(CENT, ROUND_HALF_UP) for part in parts]
    shares[-1] = total - sum(shares[:-1], ZERO)
    # Rounding can leave the last share below zero when it is very small.
    for index in range(len(shares) - 2, -1, -1):
        if shares[-1] >= 0:
            break
        taken = min(shares[index], -shares[-1])
        shares[index] -= taken
        shares[-1] += taken
    return shares


def price(
    db: Session,
    quantities: dict[UUID, int],
    *,
    buyer_id: UUID | None = None,
    delivery: str = "standard",
    promo_code: str | None = None,
    pin: str | None = None,
    lock_promotion: bool = False,
) -> dict:
    lines = line_views(db, quantities)
    subtotal = sum((Decimal(line["subtotal"]) for line in lines), ZERO)
    terms = policies(db, (line["seller_id"] for line in lines))
    by_seller = defaultdict(list)
    for line in lines:
        by_seller[line["seller_id"]].append(line)

    groups = []
    delivery_charge = ZERO
    for seller_id, items in by_seller.items():
        policy = terms.get(seller_id)
        standard_days = max(line["delivery_days"] for line in items)
        express = None
        if policy is not None and policy.express_fee is not None:
            # A faster option that is not faster is not offered.
            if policy.express_days < standard_days:
                express = {
                    "fee": money(policy.express_fee),
                    "days": policy.express_days,
                }
        chosen = "express" if delivery == "express" and express else "standard"
        fee = policy.express_fee if chosen == "express" else ZERO
        delivery_charge += fee
        groups.append(
            {
                "seller_id": seller_id,
                "seller": items[0]["seller"],
                "line_ids": [line["id"] for line in items],
                "subtotal": money(sum((Decimal(i["subtotal"]) for i in items), ZERO)),
                "delivery": chosen,
                "delivery_charge": money(fee),
                "delivery_days": express["days"]
                if chosen == "express"
                else standard_days,
                "standard_days": standard_days,
                "express": express,
                "serviceable": serviceable(policy, pin),
                "return_days": policy.return_days if policy else None,
            }
        )
    groups.sort(key=lambda group: (group["seller"], str(group["seller_id"])))

    promotion, problem = None, None
    discount = ZERO
    if promo_code and lines:
        promotion, problem = find_promotion(
            db, promo_code, buyer_id, subtotal, lock=lock_promotion
        )
        if promotion is not None:
            discount = discount_for(promotion, subtotal)

    # The first four values keep the original quote format, so a quote taken
    # before this change still matches an unchanged cart.
    quoted = [
        [str(line["id"]), line["quantity"], line["unit_price"], line["delivery_days"]]
        for line in lines
    ]
    if delivery != "standard" or discount:
        quoted.append([delivery, money(delivery_charge), money(discount)])
    undeliverable = any(group["serviceable"] is False for group in groups)
    return {
        "lines": lines,
        "groups": groups,
        "currency": "INR",
        "subtotal": money(subtotal),
        "delivery_charge": money(delivery_charge),
        "delivery": delivery,
        "discount": money(discount),
        "promotion": {
            "code": promo_code,
            "applied": promotion is not None,
            "description": promotion.description if promotion else None,
            "problem": problem,
        }
        if promo_code
        else None,
        "tax": "0.00",
        "total": money(subtotal + delivery_charge - discount),
        "checkout_available": bool(lines)
        and all(line["can_buy"] for line in lines)
        and not undeliverable,
        "quote": fingerprint(quoted),
    }
