from typing import Annotated
from uuid import UUID

from fastapi import (
    APIRouter,
    Cookie,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
)

from nexora.core.config import Settings
from nexora.db.session import DatabaseSession
from nexora.identity import service
from nexora.identity.models import Address, RoleName, SellerProfile, User
from nexora.identity.schemas import (
    AddressInput,
    AddressView,
    Login,
    PasswordChange,
    ProfileUpdate,
    RecoveryCompletion,
    RecoveryRequest,
    Registration,
    SellerInput,
    SellerView,
    SessionState,
    UserView,
)
from nexora.identity.throttle import client_ip

ACCESS_COOKIE = "nexora_access"
REFRESH_COOKIE = "nexora_refresh"
API_PATH = "/api/v1"
AUTH_PATH = f"{API_PATH}/auth"
AccessCookie = Annotated[str | None, Cookie(alias=ACCESS_COOKIE, max_length=128)]
RefreshCookie = Annotated[str | None, Cookie(alias=REFRESH_COOKIE, max_length=128)]


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


AppSettings = Annotated[Settings, Depends(get_settings)]


def protect_browser_requests(
    request: Request, response: Response, settings: AppSettings
) -> None:
    response.headers["Cache-Control"] = "no-store"
    if request.method not in {"GET", "HEAD", "OPTIONS"} and (
        request.headers.get("origin") != settings.public_origin
        or request.headers.get("x-nexora-request") != "1"
    ):
        raise HTTPException(403, "Request origin could not be verified")


router = APIRouter(prefix=API_PATH, dependencies=[Depends(protect_browser_requests)])


def write_cookies(
    response: Response, tokens: service.TokenPair, settings: Settings
) -> None:
    for name, value, lifetime, path in (
        (ACCESS_COOKIE, tokens.access, tokens.access_seconds, API_PATH),
        (REFRESH_COOKIE, tokens.refresh, tokens.refresh_seconds, AUTH_PATH),
    ):
        response.set_cookie(
            name,
            value,
            max_age=lifetime,
            path=path,
            httponly=True,
            secure=settings.secure_cookies,
            samesite="strict",
        )


def current_user(db: DatabaseSession, access: AccessCookie = None) -> User:
    user = service.lookup_user(db, access) if access else None
    if user is None:
        raise HTTPException(401, "Sign in to continue")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_role(role: RoleName):
    def authorize(user: CurrentUser) -> User:
        if user.role_name != role:
            raise HTTPException(
                403, "Your account does not have access to this operation"
            )
        return user

    return authorize


Customer = Annotated[User, Depends(require_role(RoleName.CUSTOMER))]
Seller = Annotated[User, Depends(require_role(RoleName.SELLER))]
Admin = Annotated[User, Depends(require_role(RoleName.ADMIN))]


@router.post("/auth/register", response_model=UserView, status_code=201)
def register(data: Registration, request: Request, db: DatabaseSession) -> User:
    request.app.state.register_throttle.acquire(client_ip(request))
    user = service.create_user(db, data)
    if user is None:
        raise HTTPException(409, "An account with this email already exists")
    return user


@router.post("/auth/login", response_model=UserView)
def login(
    credentials: Login,
    request: Request,
    db: DatabaseSession,
    response: Response,
    settings: AppSettings,
    access: AccessCookie = None,
    refresh: RefreshCookie = None,
) -> User:
    throttle = request.app.state.login_throttle
    key = throttle.acquire(str(credentials.email))
    user = service.verify_login(db, credentials)
    if user is None:
        raise HTTPException(401, "Email or password is incorrect")
    throttle.clear(key)
    service.revoke_session(db, access, refresh)
    device = request.headers.get("user-agent", "")[:160] or None
    write_cookies(response, service.start_session(db, user, settings, device), settings)
    return user


@router.post("/auth/refresh", status_code=204)
def refresh_session(
    request: Request,
    db: DatabaseSession,
    response: Response,
    settings: AppSettings,
    refresh: RefreshCookie = None,
) -> None:
    tokens = None
    if refresh:
        # A visitor without a session has nothing to guess, so they never use up
        # the attempts that everyone at the same address shares.
        request.app.state.refresh_throttle.acquire(client_ip(request))
        tokens = service.rotate_session(db, refresh, settings)
    if tokens is None:
        raise HTTPException(401, "Session has expired. Sign in again.")
    write_cookies(response, tokens, settings)


@router.post("/auth/logout", status_code=204)
def logout(
    db: DatabaseSession,
    response: Response,
    settings: AppSettings,
    access: AccessCookie = None,
    refresh: RefreshCookie = None,
) -> None:
    service.revoke_session(db, access, refresh)
    for name, path in ((ACCESS_COOKIE, API_PATH), (REFRESH_COOKIE, AUTH_PATH)):
        response.delete_cookie(
            name,
            path=path,
            httponly=True,
            secure=settings.secure_cookies,
            samesite="strict",
        )


@router.get("/auth/me", response_model=UserView)
def me(user: CurrentUser) -> User:
    return user


@router.get("/auth/session", response_model=SessionState)
def session_state(
    db: DatabaseSession, access: AccessCookie = None, refresh: RefreshCookie = None
) -> dict:
    """Who is visiting. A guest is an ordinary answer here, not an error."""
    user = service.lookup_user(db, access) if access else None
    return {"user": user, "renewable": user is None and bool(refresh)}


@router.post("/auth/recovery", status_code=202)
def request_recovery(data: RecoveryRequest, request: Request, db: DatabaseSession):
    request.app.state.recovery_throttle.acquire(client_ip(request))
    service.request_recovery(db, str(data.email))
    return {"status": "received"}


@router.post("/auth/recovery/complete", status_code=204)
def complete_recovery(data: RecoveryCompletion, request: Request, db: DatabaseSession):
    request.app.state.recovery_throttle.acquire(client_ip(request))
    if not service.complete_recovery(db, data.token, data.new_password):
        raise HTTPException(410, "This recovery link has expired or was already used")


@router.put("/account/password", status_code=204)
def change_password(
    data: PasswordChange,
    request: Request,
    db: DatabaseSession,
    user: CurrentUser,
    access: AccessCookie = None,
):
    request.app.state.recovery_throttle.acquire(str(user.id))
    if not service.change_password(
        db, user, data.current_password, data.new_password, access
    ):
        raise HTTPException(403, "The current password is not correct")


@router.get("/account/sessions")
def sessions(db: DatabaseSession, user: CurrentUser, access: AccessCookie = None):
    return service.active_sessions(db, user.id, access)


@router.delete("/account/sessions/{session_id}", status_code=204)
def end_session(session_id: UUID, db: DatabaseSession, user: CurrentUser):
    if not service.end_sessions(db, user.id, session_id=session_id):
        raise HTTPException(404, "Session not found")


@router.delete("/account/sessions", status_code=204)
def end_other_sessions(
    db: DatabaseSession, user: CurrentUser, access: AccessCookie = None
):
    service.end_sessions(db, user.id, keep_access=access)


@router.patch("/account/profile", response_model=UserView)
def update_profile(data: ProfileUpdate, user: CurrentUser) -> User:
    user.display_name = data.display_name
    return user


@router.get("/account/addresses", response_model=list[AddressView])
def addresses(db: DatabaseSession, user: CurrentUser) -> list[Address]:
    return service.list_addresses(db, user.id)


@router.post("/account/addresses", response_model=AddressView, status_code=201)
def add_address(data: AddressInput, db: DatabaseSession, user: CurrentUser) -> Address:
    return service.add_address(db, user.id, data)


def require_address(
    address_id: UUID, db: DatabaseSession, user: CurrentUser
) -> Address:
    address = service.owned_address(db, user.id, address_id)
    if address is None:
        raise HTTPException(404, "Address not found")
    return address


OwnedAddress = Annotated[Address, Depends(require_address)]


@router.put("/account/addresses/{address_id}", response_model=AddressView)
def update_address(data: AddressInput, address: OwnedAddress) -> Address:
    for field, value in data.model_dump().items():
        setattr(address, field, value)
    return address


@router.delete("/account/addresses/{address_id}", status_code=204)
def delete_address(address: OwnedAddress, db: DatabaseSession) -> None:
    db.delete(address)


@router.get("/seller/onboarding", response_model=SellerView | None)
def seller_application(db: DatabaseSession, user: CurrentUser) -> SellerProfile | None:
    return service.seller_for_user(db, user.id)


@router.post("/seller/onboarding", response_model=SellerView, status_code=201)
def apply_as_seller(
    data: SellerInput, db: DatabaseSession, user: Customer
) -> SellerProfile:
    application = service.apply_as_seller(db, user, data)
    if application is None:
        raise HTTPException(409, "A seller application already exists for this account")
    return application


def require_seller_profile(
    profile_id: UUID, db: DatabaseSession, user: Seller
) -> SellerProfile:
    profile = service.seller_for_user(db, user.id)
    if profile is None or profile.id != profile_id or profile.status != "approved":
        raise HTTPException(404, "Seller profile not found")
    return profile


OwnedSeller = Annotated[SellerProfile, Depends(require_seller_profile)]


@router.get("/seller/profiles/{profile_id}", response_model=SellerView)
def seller_profile(profile: OwnedSeller) -> SellerProfile:
    return profile


@router.put("/seller/profiles/{profile_id}", response_model=SellerView)
def update_seller_profile(data: SellerInput, profile: OwnedSeller) -> SellerProfile:
    profile.business_name = data.business_name
    profile.description = data.description
    return profile


@router.get("/admin/seller-applications", response_model=list[SellerView])
def seller_applications(db: DatabaseSession, _admin: Admin) -> list[SellerProfile]:
    return service.pending_sellers(db)


@router.post(
    "/admin/seller-applications/{profile_id}/approve", response_model=SellerView
)
def approve_seller(
    profile_id: UUID, db: DatabaseSession, admin: Admin
) -> SellerProfile:
    profile = service.approve_seller(db, admin, profile_id)
    if profile is None:
        raise HTTPException(404, "Seller application not found")
    return profile


@router.get("/admin/recovery")
def recovery_requests(db: DatabaseSession, _admin: Admin):
    return service.recovery_requests(db)


@router.post("/admin/recovery/{request_id}/link")
def issue_recovery(
    request_id: UUID, db: DatabaseSession, admin: Admin, settings: AppSettings
):
    issued = service.issue_recovery(db, admin, request_id)
    if issued is None:
        raise HTTPException(404, "Recovery request not found")
    token, expires_at = issued
    # The token sits after "#", so it never reaches a server log.
    return {
        "link": f"{settings.public_origin}/recover#{token}",
        "expires_at": expires_at,
    }


@router.delete("/admin/recovery/{request_id}", status_code=204)
def dismiss_recovery(request_id: UUID, db: DatabaseSession, admin: Admin):
    if not service.dismiss_recovery(db, admin, request_id):
        raise HTTPException(404, "Recovery request not found")


@router.get("/admin/audit")
def audit_history(
    db: DatabaseSession,
    _admin: Admin,
    action: Annotated[str | None, Query(max_length=40)] = None,
    page: Annotated[int, Query(ge=1, le=10000)] = 1,
):
    return service.audit_page(db, action, page)
