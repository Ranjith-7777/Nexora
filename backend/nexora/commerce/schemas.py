from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from nexora.identity.schemas import Input


class Quantity(Input):
    quantity: Annotated[int, Field(ge=1, le=999)]


class CheckoutInput(Input):
    address_id: UUID
    idempotency_key: UUID
    quote: Annotated[str, StringConstraints(pattern="^[a-f0-9]{64}$")]
    simulation: Literal["success", "failure"]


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
