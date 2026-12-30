from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, HttpUrl, StringConstraints, field_validator

from nexora.identity.schemas import Input

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=160)
]
Amount = Annotated[
    Decimal, Field(ge=0, max_digits=12, decimal_places=2, allow_inf_nan=False)
]
Stock = Annotated[int, Field(ge=0, le=1_000_000)]
Delivery = Annotated[int, Field(ge=1, le=60)]


class ImageInput(Input):
    url: Annotated[str, StringConstraints(max_length=500)]
    alt_text: Title

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        parsed = HttpUrl(value)
        if parsed.scheme != "https" or parsed.username or parsed.password:
            raise ValueError("Provide a public HTTPS image URL")
        return str(parsed)


class ProductInput(Input):
    name: Title
    category: str
    description: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=5, max_length=4000)
    ]
    sku: Annotated[str, StringConstraints(pattern="^[A-Z0-9][A-Z0-9_-]{2,79}$")]
    manufacturer: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
        ]
        | None
    ) = None
    model_name: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
        ]
        | None
    ) = None
    attributes: dict[str, Annotated[str, StringConstraints(max_length=500)]] = Field(
        max_length=48
    )
    images: list[ImageInput] = Field(default_factory=list, max_length=6)


class VariantInput(Input):
    sku: Annotated[str, StringConstraints(pattern="^[A-Z0-9][A-Z0-9_-]{2,79}$")]
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]
    options: dict[
        Annotated[str, StringConstraints(pattern="^[a-z][a-z0-9_]{0,39}$")],
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
        ],
    ] = Field(default_factory=dict, max_length=6)


class CategoryUpdate(Input):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)
    ]
    hidden: bool


class ImageUpdate(Input):
    images: list[ImageInput] = Field(max_length=6)


class DescriptionUpdate(Input):
    description: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=5, max_length=4000)
    ]


class ListingInput(Input):
    variant_id: UUID
    unit_price: Amount
    delivery_days: Delivery
    stock: Stock


class ListingUpdate(Input):
    unit_price: Amount
    delivery_days: Delivery
    active: bool


class StockUpdate(Input):
    stock: Stock


class Review(Input):
    decision: Literal["approved", "rejected", "archived"]
