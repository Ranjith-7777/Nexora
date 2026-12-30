from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, StringConstraints, model_validator

from nexora.identity.schemas import Input


class Quantity(Input):
    quantity: Annotated[int, Field(ge=1, le=999)]


PromoCode = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_upper=True, pattern="^[A-Za-z0-9]{3,24}$"
    ),
]
Pin = Annotated[str, StringConstraints(pattern="^[1-9][0-9]{5}$")]
DeliveryOption = Literal["standard", "express"]


class GuestLine(Input):
    listing_id: UUID
    quantity: Annotated[int, Field(ge=1, le=999)]


class GuestCart(Input):
    items: list[GuestLine] = Field(max_length=60)
    delivery: DeliveryOption = "standard"
    promo_code: PromoCode | None = None
    pin: Pin | None = None


class CheckoutInput(Input):
    address_id: UUID
    idempotency_key: UUID
    quote: Annotated[str, StringConstraints(pattern="^[a-f0-9]{64}$")]
    # What the simulated payment provider answers. "delayed" leaves the payment
    # open until its result is posted separately.
    simulation: Literal["success", "failure", "cancelled", "delayed"]
    delivery: DeliveryOption = "standard"
    promo_code: PromoCode | None = None
    only: list[UUID] | None = Field(default=None, min_length=1, max_length=60)


class PaymentResult(Input):
    result: Literal["success", "failure"]


class ReturnInput(Input):
    order_item_id: UUID
    kind: Literal["return", "replacement"]
    quantity: Annotated[int, Field(ge=1, le=999)]
    reason: Literal[
        "damaged", "wrong_item", "does_not_fit", "not_as_described", "changed_mind"
    ]
    details: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None
    ) = None


class ReturnAction(Input):
    action: Literal["approve", "reject", "receive", "refund", "replace"]
    note: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None
    ) = None
    restock: bool = False
    carrier: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
        ]
        | None
    ) = None
    tracking_number: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
        ]
        | None
    ) = None

    @model_validator(mode="after")
    def complete(self):
        if self.action == "replace" and not (self.carrier and self.tracking_number):
            raise ValueError("A replacement needs a carrier and tracking number")
        if self.action == "reject" and not self.note:
            raise ValueError("Tell the customer why the request was declined")
        return self


class PolicyInput(Input):
    return_days: Annotated[int, Field(ge=0, le=90)] | None = None
    express_fee: (
        Annotated[
            Decimal, Field(ge=0, le=100000, decimal_places=2, allow_inf_nan=False)
        ]
        | None
    ) = None
    express_days: Annotated[int, Field(ge=1, le=30)] | None = None
    pin_prefixes: (
        list[Annotated[str, StringConstraints(pattern="^[1-9][0-9]{0,5}$")]] | None
    ) = Field(default=None, max_length=200)
    warranty: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None
    ) = None
    support_note: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None
    ) = None

    @model_validator(mode="after")
    def express(self):
        if (self.express_fee is None) != (self.express_days is None):
            raise ValueError("Give both the express fee and its delivery days")
        return self


class PromotionInput(Input):
    code: PromoCode
    description: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)
    ]
    percent: Annotated[int, Field(ge=1, le=90)] | None = None
    amount: (
        Annotated[
            Decimal, Field(gt=0, le=1_000_000, decimal_places=2, allow_inf_nan=False)
        ]
        | None
    ) = None
    minimum_subtotal: Annotated[
        Decimal, Field(ge=0, le=10_000_000, decimal_places=2, allow_inf_nan=False)
    ] = Decimal("0")
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    max_redemptions: Annotated[int, Field(ge=1, le=1_000_000)] | None = None
    per_customer: Annotated[int, Field(ge=1, le=100)] = 1

    @model_validator(mode="after")
    def consistent(self):
        if (self.percent is None) == (self.amount is None):
            raise ValueError("Give either a percentage or an amount")
        if self.ends_at <= self.starts_at:
            raise ValueError("The promotion must end after it starts")
        return self


class PromotionState(Input):
    active: bool


class OrderAction(Input):
    action: Literal["ship", "deliver", "cancel"]
    carrier: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
        ]
        | None
    ) = None
    tracking_number: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
        ]
        | None
    ) = None

    @model_validator(mode="after")
    def shipping_details(self):
        if self.action == "ship" and not (self.carrier and self.tracking_number):
            raise ValueError("A shipment needs a carrier and tracking number")
        return self
