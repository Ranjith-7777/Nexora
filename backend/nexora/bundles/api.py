from fastapi import APIRouter, Depends, Request

from nexora.bundles.schemas import OptimizationInput
from nexora.bundles.service import optimize
from nexora.db.session import DatabaseSession
from nexora.identity.api import Customer, protect_browser_requests

router = APIRouter(
    prefix="/api/v1/bundles", dependencies=[Depends(protect_browser_requests)]
)


@router.post("/optimize")
def optimize_bundles(
    data: OptimizationInput, request: Request, db: DatabaseSession, user: Customer
):
    request.app.state.optimize_throttle.acquire(str(user.id))
    return optimize(db, user.id, data)
