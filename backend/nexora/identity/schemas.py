from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, StringConstraints

from nexora.identity.models import RoleName

Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]
Password = Annotated[str, StringConstraints(min_length=12, max_length=128)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Input):
    email: EmailStr
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class Registration(Input):
    email: EmailStr
    display_name: Name
    password: Password


class ProfileUpdate(Input):
    display_name: Name


class PasswordChange(Input):
    current_password: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    new_password: Password


class RecoveryRequest(Input):
    email: EmailStr


class RecoveryCompletion(Input):
    token: Annotated[str, StringConstraints(min_length=20, max_length=128)]
    new_password: Password


class UserView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: EmailStr
    display_name: str
    role_name: RoleName


class SessionState(BaseModel):
    user: UserView | None
    renewable: bool


class AddressInput(Input):
    recipient: Name
    line1: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)
    ]
    line2: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)] | None
    ) = None
    city: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
    ]
    region: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None
    ) = None
    postal_code: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=24)
    ]
    country_code: Annotated[str, StringConstraints(pattern="^[A-Z]{2}$")]


class AddressView(AddressInput):
    model_config = ConfigDict(from_attributes=True)

    id: UUID


class SellerInput(Input):
    business_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)
    ]
    description: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=2000)
    ]


class SellerView(SellerInput):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    status: Literal["pending", "approved"]
