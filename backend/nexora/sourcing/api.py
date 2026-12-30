from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi import Request as HttpRequest
from sqlalchemy import or_, select

from nexora.catalog.api import ApprovedSeller
from nexora.db.session import DatabaseSession
from nexora.identity.api import Customer, protect_browser_requests
from nexora.identity.models import SellerProfile
from nexora.missions import service as missions
from nexora.missions.models import Mission
from nexora.sourcing import service
from nexora.sourcing.models import Bid, Composition, Request
from nexora.sourcing.schemas import (
    BidInput,
    ComposeInput,
    Confirmation,
    Publication,
    PurchaseInput,
)

router = APIRouter(prefix="/api/v1", dependencies=[Depends(protect_browser_requests)])


def detail(db, row):
    return {
        **service.request_view(row, customer=True),
        "bids": [service.bid_view(bid) for bid in service.bids(db, row)],
        "compositions": [
            service.composition_view(db, item)
            for item in db.scalars(
                select(Composition)
                .where(Composition.request_id == row.id)
                .order_by(Composition.created_at, Composition.id)
            )
        ],
    }


@router.get("/sourcing/sellers")
def sellers(db: DatabaseSession, user: Customer):
    return [
        {"id": row.id, "business_name": row.business_name}
        for row in db.scalars(
            select(SellerProfile)
            .where(SellerProfile.status == "approved")
            .order_by(SellerProfile.business_name)
        )
    ]


@router.get("/missions/{mission_id}/sourcing")
def requests(mission_id: UUID, db: DatabaseSession, user: Customer):
    mission = missions.mission_for(db, user.id, mission_id)
    return [
        detail(db, row)
        for row in db.scalars(
            select(Request)
            .where(Request.mission_id == mission.id)
            .order_by(Request.created_at.desc(), Request.id)
        )
    ]


@router.post("/missions/{mission_id}/sourcing", status_code=201)
def publish(mission_id: UUID, data: Publication, db: DatabaseSession, user: Customer):
    mission = missions.mission_for(db, user.id, mission_id, write=True)
    return detail(db, service.publish(db, mission, data))


@router.get("/sourcing/{request_id}")
def get_request(request_id: UUID, db: DatabaseSession, user: Customer):
    _, row = service.buyer_request(db, user.id, request_id)
    return detail(db, row)


@router.post("/sourcing/{request_id}/close")
def close(request_id: UUID, db: DatabaseSession, user: Customer):
    mission, row = service.buyer_request(db, user.id, request_id, write=True)
    if row.state != "open":
        raise HTTPException(409, "This request is already closed")
    row.state = "closed"
    missions.event(db, mission, "SourcingRequestClosed", {"request_id": row.id})
    return detail(db, row)


@router.post("/sourcing/{request_id}/compose")
def compose(
    request_id: UUID,
    data: ComposeInput,
    request: HttpRequest,
    db: DatabaseSession,
    user: Customer,
):
    request.app.state.optimize_throttle.acquire(str(user.id))
    mission, row = service.buyer_request(db, user.id, request_id, write=True)
    return service.compose(db, mission, row, data)


@router.post("/sourcing/{request_id}/compositions/{composition_id}/accept")
def accept(
    request_id: UUID,
    composition_id: UUID,
    data: Confirmation,
    db: DatabaseSession,
    user: Customer,
):
    mission, row = service.buyer_request(db, user.id, request_id, write=True)
    item = service.composition_for(db, row, composition_id, lock=True)
    service.accept(db, mission, row, item)
    return service.composition_view(db, item)


@router.post("/sourcing/{request_id}/compositions/{composition_id}/purchase")
def purchase(
    request_id: UUID,
    composition_id: UUID,
    data: PurchaseInput,
    db: DatabaseSession,
    user: Customer,
):
    mission, row = service.buyer_request(db, user.id, request_id, write=True)
    return service.purchase(
        db,
        mission,
        row,
        service.composition_for(db, row, composition_id, lock=True),
        data,
    )


@router.post("/sourcing/{request_id}/compositions/{composition_id}/compensate")
def compensate(
    request_id: UUID,
    composition_id: UUID,
    data: Confirmation,
    db: DatabaseSession,
    user: Customer,
):
    mission, row = service.buyer_request(db, user.id, request_id, write=True)
    return service.compensate(
        db, mission, service.composition_for(db, row, composition_id, lock=True)
    )


def seller_detail(db, row, seller, mission):
    return {
        **service.request_view(row),
        "can_bid": service.active(row, mission),
        "bids": [
            service.bid_view(bid)
            for bid in db.scalars(
                select(Bid)
                .where(Bid.request_id == row.id, Bid.seller_id == seller.id)
                .order_by(Bid.created_at, Bid.id)
            )
        ],
    }


@router.get("/seller/sourcing")
def seller_requests(db: DatabaseSession, seller: ApprovedSeller):
    submitted = select(Bid.request_id).where(Bid.seller_id == seller.id)
    rows = db.execute(
        select(Request, Mission)
        .join(Mission)
        .where(
            or_(
                Request.id.in_(submitted),
                (Request.state == "open") & (Request.expires_at > service.now()),
            )
        )
        .order_by(Request.created_at.desc(), Request.id)
    ).all()
    return [
        seller_detail(db, row, seller, mission)
        for row, mission in rows
        if (
            service.active(row, mission)
            and (not row.invitations or str(seller.id) in row.invitations)
        )
        or db.scalar(
            select(Bid.id)
            .where(Bid.request_id == row.id, Bid.seller_id == seller.id)
            .limit(1)
        )
        is not None
    ]


@router.get("/seller/sourcing/{request_id}")
def seller_request(request_id: UUID, db: DatabaseSession, seller: ApprovedSeller):
    own_bid = db.scalar(
        select(Bid.id)
        .where(Bid.request_id == request_id, Bid.seller_id == seller.id)
        .limit(1)
    )
    if own_bid is not None:
        row = db.get(Request, request_id)
        mission = db.get(Mission, row.mission_id)
    else:
        mission, row = service.seller_request(db, seller, request_id)
    return seller_detail(db, row, seller, mission)


@router.post("/seller/sourcing/{request_id}/bids", status_code=201)
def bid(request_id: UUID, data: BidInput, db: DatabaseSession, seller: ApprovedSeller):
    mission, row = service.seller_request(db, seller, request_id, lock=True)
    return service.bid_view(service.submit_bid(db, seller, mission, row, data))


@router.post("/seller/sourcing/{request_id}/bids/{bid_id}/withdraw")
def withdraw(
    request_id: UUID, bid_id: UUID, db: DatabaseSession, seller: ApprovedSeller
):
    _, row = service.seller_request(db, seller, request_id, lock=True)
    bid = db.scalar(
        select(Bid).where(
            Bid.id == bid_id, Bid.request_id == row.id, Bid.seller_id == seller.id
        )
    )
    if bid is None:
        raise HTTPException(404, "Quote not found")
    if bid.state != "open":
        raise HTTPException(409, "This quote can no longer be withdrawn")
    bid.state = "withdrawn"
    return service.bid_view(bid)
