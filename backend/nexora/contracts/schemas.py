from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from nexora.compatibility.schemas import Input

Amount = Annotated[
    Decimal, Field(ge=0, le=1_000_000_000, decimal_places=2, allow_inf_nan=False)
]


class PriceRule(Input):
    kind: Literal["max_price"]
    listing_id: UUID
    maximum: Amount


class DependencyRule(Input):
    kind: Literal["dependency_reserved"]
    listing_id: UUID
    quantity: int = Field(ge=1, le=30)


class DeliveryRule(Input):
    kind: Literal["delivery_by"]
    date: date


class SpendRule(Input):
    kind: Literal["spend_cap"]
    maximum: Amount


class BrandRule(Input):
    kind: Literal["preferred_brand"]
    slot: int = Field(ge=1, le=8)
    manufacturer: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]


Rule = Annotated[
    PriceRule | DependencyRule | DeliveryRule | SpendRule | BrandRule,
    Field(discriminator="kind"),
]


class ContractInput(Input):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]
    mode: Literal["notify", "simulate_purchase"]
    spending_limit: Amount
    expires_at: datetime
    rules: list[Rule] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def valid(self):
        if self.expires_at.tzinfo is None or self.expires_at <= datetime.now(UTC):
            raise ValueError("Choose a future expiry with a timezone")
        brands = {}
        for rule in self.rules:
            if isinstance(rule, BrandRule):
                brand = rule.manufacturer.casefold()
                if rule.slot in brands and brand != brands[rule.slot]:
                    raise ValueError("Conflicting preferred brands for one requirement")
                brands[rule.slot] = brand
        return self


class Authorization(Input):
    bundle_version: int = Field(ge=1)
    address_id: UUID | None = None
    confirm: Literal[True]
