from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from nexora.compatibility.schemas import Input


class Publication(Input):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]
    expires_at: datetime
    invitations: set[UUID] = Field(default_factory=set, max_length=30)

    @model_validator(mode="after")
    def future_expiry(self):
        if self.expires_at.tzinfo is None or self.expires_at <= datetime.now(UTC):
            raise ValueError("Choose a future expiry with a timezone")
        return self


class BidLine(Input):
    slot: int = Field(ge=1, le=8)
    listing_id: UUID


class BidInput(Input):
    expires_at: datetime
    lines: list[BidLine] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def validate_bid(self):
        if self.expires_at.tzinfo is None or self.expires_at <= datetime.now(UTC):
            raise ValueError("Choose a future bid expiry")
        if len({line.slot for line in self.lines}) != len(self.lines):
            raise ValueError("Offer at most one listing per requirement")
        return self


class ComposeInput(Input):
    bid_ids: set[UUID] = Field(min_length=1, max_length=30)


class PurchaseInput(Input):
    key: UUID
    address_id: UUID
    simulation: Literal["success", "failure"] = "success"


class Confirmation(Input):
    confirm: Literal[True]
