from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator

from nexora.compatibility.schemas import (
    Attributes,
    Domain,
    Input,
    Key,
    Placement,
    RoomConstraints,
)

Priority = Literal[
    "price", "delivery", "vendors", "preferences", "reuse", "quality", "harmony"
]


class Slot(Input):
    category: Key
    placement: Placement = Field(default_factory=Placement)
    must_match: Attributes = Field(default_factory=dict)
    prefer: Attributes = Field(default_factory=dict)
    product_id: UUID | None = None
    listing_id: UUID | None = None
    owned_product_id: UUID | None = None


class OptimizationInput(Input):
    domain: Domain
    configuration_id: UUID | None = None
    replace_owned_product_ids: set[UUID] = Field(default_factory=set, max_length=30)
    reuse_owned: bool = True
    budget: Annotated[
        Decimal, Field(ge=0, le=1_000_000_000, decimal_places=2, allow_inf_nan=False)
    ]
    max_delivery_days: Annotated[int, Field(ge=1, le=60)] = 60
    max_vendors: Annotated[int, Field(ge=1, le=8)] = 8
    allowed_seller_ids: set[UUID] = Field(default_factory=set, max_length=30)
    priority: Priority = "price"
    room: RoomConstraints | None = None
    slots: list[Slot] = Field(default_factory=list, max_length=8)
    limit: Annotated[int, Field(ge=1, le=8)] = 5

    @model_validator(mode="after")
    def valid_scope(self):
        if self.configuration_id is None and not self.slots:
            raise ValueError("Choose a saved configuration or add a bundle item")
        if self.replace_owned_product_ids and self.configuration_id is None:
            raise ValueError(
                "Select the saved configuration containing the items to replace"
            )
        if self.room and self.domain != "home":
            raise ValueError("Room requirements apply only to furnishings")
        return self


class PreviewItem(Input):
    category: Key
    product_id: UUID | None = None
    prefer: Attributes = Field(default_factory=dict)
    must_match: Attributes = Field(default_factory=dict)


class PreviewInput(Input):
    budget: Annotated[
        Decimal, Field(ge=0, le=1_000_000_000, decimal_places=2, allow_inf_nan=False)
    ]
    items: list[PreviewItem] = Field(min_length=1, max_length=12)
    max_delivery_days: Annotated[int, Field(ge=1, le=60)] = 60
    priority: Literal["price", "delivery", "quality", "preferences"] = "price"

    @model_validator(mode="after")
    def bounded(self):
        if len({item.category for item in self.items}) != len(self.items):
            raise ValueError("Choose each kind of item once")
        return self
