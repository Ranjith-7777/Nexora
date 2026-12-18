from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from nexora.identity.schemas import Input


class SearchFilters(Input):
    category: str | None = Field(None, max_length=80)
    domain: Literal["pc", "home"] | None = None
    minimum: Decimal | None = Field(None, ge=0, le=1_000_000_000, allow_inf_nan=False)
    maximum: Decimal | None = Field(None, ge=0, le=1_000_000_000, allow_inf_nan=False)
    attributes: list[Annotated[str, StringConstraints(max_length=180)]] = Field(
        default_factory=list, max_length=12
    )
    minimum_dimensions_cm: dict[
        Literal["width_cm", "height_cm", "depth_cm"],
        Annotated[Decimal, Field(gt=0, le=10_000, allow_inf_nan=False)],
    ] = Field(default_factory=dict)
    page: int = Field(1, ge=1, le=10000)
    size: int = Field(16, ge=1, le=48)
    sort: Literal["relevance", "price_asc", "price_desc"] = "relevance"

    @model_validator(mode="after")
    def check_price(self):
        if (
            self.minimum is not None
            and self.maximum is not None
            and self.minimum > self.maximum
        ):
            raise ValueError("Minimum exceeds maximum price")
        return self


class TextSearch(SearchFilters):
    query: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
    ]
    method: Literal["semantic", "hybrid", "rrf", "adaptive", "functional"] = (
        "functional"
    )


class ImageSearch(SearchFilters):
    query: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    image_weight: float = Field(0.65, ge=0, le=1, allow_inf_nan=False)
    fusion: Literal["score", "embedding"] = "score"
    crop: list[float] | None = Field(None, min_length=4, max_length=4)
