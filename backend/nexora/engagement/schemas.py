from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from nexora.commerce.schemas import GuestLine
from nexora.identity.schemas import Input

ListName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]


class ListInput(Input):
    name: ListName
    kind: Literal["list", "setup"] = "list"
    items: list["ItemInput"] = Field(default_factory=list, max_length=60)


class ListRename(Input):
    name: ListName


class ItemInput(Input):
    product_id: UUID
    quantity: Annotated[int, Field(ge=1, le=99)] = 1


class GuestMerge(Input):
    """Everything a visitor collected in this browser before signing in."""

    cart: list[GuestLine] = Field(default_factory=list, max_length=60)
    saved: list[UUID] = Field(default_factory=list, max_length=200)
    viewed: list[UUID] = Field(default_factory=list, max_length=24)


class AlertInput(Input):
    product_id: UUID
    kind: Literal["price", "stock"]
    target: (
        Annotated[
            Decimal,
            Field(gt=0, le=1_000_000_000, decimal_places=2, allow_inf_nan=False),
        ]
        | None
    ) = None

    @model_validator(mode="after")
    def price_needs_target(self):
        if (self.kind == "price") != (self.target is not None):
            raise ValueError("A price alert needs a target price")
        return self


class PreferenceInput(Input):
    orders: bool
    alerts: bool
    support: bool


class ReviewInput(Input):
    product_id: UUID
    rating: Annotated[int, Field(ge=1, le=5)]
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)
    ]
    body: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=10, max_length=3000)
    ]


class ReviewModeration(Input):
    status: Literal["published", "hidden"]
