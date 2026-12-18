from typing import Literal
from uuid import UUID

from pydantic import Field

from nexora.compatibility.schemas import Input


class Approval(Input):
    alternative: int = Field(ge=1, le=8)


class Application(Input):
    idempotency_key: UUID
    address_id: UUID | None = None


class DemoDisruption(Input):
    listing_id: UUID
    scenario: Literal["out_of_stock", "price_increase", "delivery_delay"]
