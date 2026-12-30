from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Label = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)
]
Key = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{0,79}$")]
Value = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
]
Attributes = Annotated[dict[Key, Value], Field(max_length=64)]
Dimension = Annotated[float, Field(gt=0, le=100000, allow_inf_nan=False)]
Coordinate = Annotated[float, Field(ge=0, le=100000, allow_inf_nan=False)]
Domain = Literal["pc", "home"]
Kind = Literal[
    "depends_on",
    "compatible_with",
    "incompatible_with",
    "requires_accessory",
    "optional_accessory",
    "alternative_to",
    "replaces",
    "complements",
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OwnedInput(Input):
    product_id: UUID | None = None
    name: Label | None = None
    category: Key | None = None
    attributes: Attributes = Field(default_factory=dict)

    @model_validator(mode="after")
    def identify(self):
        if self.product_id is None and (not self.name or not self.category):
            raise ValueError("Enter a name and category for a manual product")
        return self


class Placement(Input):
    x_cm: Coordinate | None = None
    y_cm: Coordinate | None = None
    z_cm: Coordinate = 0
    rotate: bool = False
    clearance_width_cm: Coordinate = 0
    clearance_depth_cm: Coordinate = 0
    clearance_height_cm: Coordinate = 0

    @model_validator(mode="after")
    def coordinates(self):
        if (self.x_cm is None) != (self.y_cm is None):
            raise ValueError("Provide both horizontal placement coordinates")
        return self


class Member(Input):
    owned_product_id: UUID
    placement: Placement = Field(default_factory=Placement)


class RoomConstraints(Input):
    width_cm: Dimension | None = None
    depth_cm: Dimension | None = None
    height_cm: Dimension | None = None
    required_categories: list[Key] = Field(default_factory=list, max_length=20)
    must_match: dict[Key, Attributes] = Field(default_factory=dict, max_length=20)
    prefer: dict[Key, Attributes] = Field(default_factory=dict, max_length=20)


class ConfigurationInput(Input):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]
    domain: Domain
    requirements: RoomConstraints = Field(default_factory=RoomConstraints)
    items: list[Member] = Field(default_factory=list, max_length=30)


class RelationshipInput(Input):
    source_id: UUID
    target_id: UUID
    kind: Kind
    explanation: Value


class HarmonyInput(Input):
    owned_product_ids: list[UUID] = Field(default_factory=list, max_length=2)
    product_ids: list[UUID] = Field(default_factory=list, max_length=2)

    @model_validator(mode="after")
    def pair(self):
        if len(set(self.owned_product_ids)) + len(set(self.product_ids)) != 2:
            raise ValueError("Choose two different products")
        return self


class ChangeInput(Input):
    owned_product_id: UUID
    replacement_product_id: UUID | None = None
    attributes: Attributes | None = None

    @model_validator(mode="after")
    def one_action(self):
        if self.replacement_product_id and self.attributes is not None:
            raise ValueError("Choose either a replacement or changed attributes")
        return self


class CheckInput(Input):
    """Do these products work together, and with what the customer owns?"""

    product_ids: list[UUID] = Field(min_length=1, max_length=12)
    include_owned: bool = False
