from fastapi import APIRouter, Depends, Request

from nexora.bundles.preview import preview
from nexora.bundles.schemas import OptimizationInput, PreviewInput
from nexora.bundles.service import optimize
from nexora.db.session import DatabaseSession
from nexora.identity.api import Customer, protect_browser_requests
from nexora.identity.throttle import client_ip

router = APIRouter(
    prefix="/api/v1/bundles", dependencies=[Depends(protect_browser_requests)]
)


@router.post("/optimize")
def optimize_bundles(
    data: OptimizationInput, request: Request, db: DatabaseSession, user: Customer
):
    request.app.state.optimize_throttle.acquire(str(user.id))
    return optimize(db, user.id, data)


@router.post("/preview")
def preview_setup(data: PreviewInput, request: Request, db: DatabaseSession):
    """A setup from live offers for anyone, signed in or not. Nothing is saved."""
    request.app.state.optimize_throttle.acquire(f"preview:{client_ip(request)}")
    return preview(db, data)
