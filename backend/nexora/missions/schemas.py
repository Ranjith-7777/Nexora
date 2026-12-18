from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from nexora.bundles.schemas import Priority, Slot
from nexora.compatibility.schemas import Domain, Input, Label, RoomConstraints


class Requirements(Input):
    configuration_id: UUID | None = None
    replace_owned_product_ids: set[UUID] = Field(default_factory=set, max_length=30)
    reuse_owned: bool = True
    room: RoomConstraints | None = None
    slots: list[Slot] = Field(default_factory=list, max_length=8)
    max_vendors: int = Field(default=8, ge=1, le=8)
    allowed_seller_ids: set[UUID] = Field(default_factory=set, max_length=30)
    priority: Priority = "price"


class MissionInput(Input):
    title: Label
    domain: Domain
    intent: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=5, max_length=3000)
    ]
    budget: Annotated[
        Decimal, Field(ge=0, le=1_000_000_000, decimal_places=2, allow_inf_nan=False)
    ]
    deadline: date
    requirements: Requirements = Field(default_factory=Requirements)

    @model_validator(mode="after")
    def future_deadline(self):
        if self.deadline <= datetime.now(UTC).date():
            raise ValueError("Choose a delivery date at least one day in the future")
        return self


class PlanInput(Input):
    reason: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)
    ] = "Customer requested a plan"


class Approval(Input):
    version: int = Field(ge=1)


class MissionPurchase(Input):
    version: int = Field(ge=1)
    address_id: UUID
    idempotency_key: UUID
    simulation: Literal["success", "failure"] = "success"


class LockInput(Input):
    slot: int = Field(ge=1, le=8)
    product_id: UUID | None = None
    listing_id: UUID | None = None
    owned_product_id: UUID | None = None


class RestoreVersion(Input):
    version: int = Field(ge=1)
    deadline: date | None = None
