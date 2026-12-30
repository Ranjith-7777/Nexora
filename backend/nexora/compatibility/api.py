from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from sqlalchemy import select

from nexora.compatibility import graph, harmony, service
from nexora.compatibility.models import Configuration, OwnedProduct, Relationship
from nexora.compatibility.schemas import (
    ChangeInput,
    CheckInput,
    ConfigurationInput,
    HarmonyInput,
    OwnedInput,
    RelationshipInput,
)
from nexora.db.session import DatabaseSession
from nexora.identity.api import (
    AccessCookie,
    Admin,
    Customer,
    protect_browser_requests,
)
from nexora.identity.service import audit, lookup_user
from nexora.intelligence.api import uploaded_image
from nexora.intelligence.images import encode_jpeg

router = APIRouter(
    prefix="/api/v1/compatibility", dependencies=[Depends(protect_browser_requests)]
)


@router.get("/products/{product_id}/graph")
def product_graph(
    product_id: UUID, db: DatabaseSession, depth: Annotated[int, Query(ge=1, le=4)] = 2
):
    service.canonical(db, product_id)
    return graph.graph_view(db, product_id, depth)


@router.put("/relationships", status_code=200)
def upsert_relationship(data: RelationshipInput, db: DatabaseSession, admin: Admin):
    edge = service.save_relationship(db, data)
    audit(db, "compatibility.relationship.save", admin.id, edge["id"])
    return edge


@router.delete("/relationships/{edge_id}", status_code=204)
def delete_relationship(edge_id: UUID, db: DatabaseSession, admin: Admin):
    edge = db.get(Relationship, edge_id, with_for_update=True)
    if edge is None:
        raise HTTPException(404, "Relationship not found")
    db.delete(edge)
    audit(db, "compatibility.relationship.remove", admin.id, edge_id)


@router.get("/owned")
def owned_products(db: DatabaseSession, user: Customer):
    return [
        service.owned_view(item)
        for item in db.scalars(
            select(OwnedProduct)
            .where(OwnedProduct.owner_id == user.id)
            .order_by(OwnedProduct.name, OwnedProduct.id)
        )
    ]


@router.post("/owned", status_code=201)
def create_owned(data: OwnedInput, db: DatabaseSession, user: Customer):
    return service.save_owned(db, user.id, data)


@router.put("/owned/{item_id}")
def update_owned(item_id: UUID, data: OwnedInput, db: DatabaseSession, user: Customer):
    return service.save_owned(
        db,
        user.id,
        data,
        service.find_private(db, OwnedProduct, user.id, item_id, lock=True),
    )


@router.delete("/owned/{item_id}", status_code=204)
def remove_owned(item_id: UUID, db: DatabaseSession, user: Customer):
    db.delete(service.find_private(db, OwnedProduct, user.id, item_id, lock=True))


@router.put("/owned/{item_id}/photo")
def upload_owned_photo(
    item_id: UUID,
    request: Request,
    db: DatabaseSession,
    user: Customer,
    image: Annotated[UploadFile, File()],
):
    item = service.find_private(db, OwnedProduct, user.id, item_id, lock=True)
    item.photo = encode_jpeg(uploaded_image(request, image))
    item.has_photo = True
    return service.owned_view(item)


@router.delete("/owned/{item_id}/photo", status_code=204)
def delete_owned_photo(item_id: UUID, db: DatabaseSession, user: Customer):
    item = service.find_private(db, OwnedProduct, user.id, item_id, lock=True)
    item.photo, item.has_photo = None, False


@router.get("/owned/{item_id}/photo")
def owned_photo(item_id: UUID, db: DatabaseSession, user: Customer):
    item = service.find_private(db, OwnedProduct, user.id, item_id)
    if not item.photo:
        raise HTTPException(404, "Photo not found")
    return Response(
        item.photo,
        media_type="image/jpeg",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/configurations")
def configurations(db: DatabaseSession, user: Customer):
    rows = db.scalars(
        select(Configuration)
        .where(Configuration.owner_id == user.id)
        .order_by(Configuration.name, Configuration.id)
    )
    return [service.config_view(row, service.members(db, row)) for row in rows]


@router.post("/configurations", status_code=201)
def create_configuration(data: ConfigurationInput, db: DatabaseSession, user: Customer):
    return service.save_config(db, user.id, data)


@router.put("/configurations/{config_id}")
def update_configuration(
    config_id: UUID, data: ConfigurationInput, db: DatabaseSession, user: Customer
):
    row = service.find_private(db, Configuration, user.id, config_id, lock=True)
    return service.save_config(db, user.id, data, row)


@router.delete("/configurations/{config_id}", status_code=204)
def delete_configuration(config_id: UUID, db: DatabaseSession, user: Customer):
    row = service.find_private(db, Configuration, user.id, config_id, lock=True)
    db.delete(row)


@router.get("/configurations/{config_id}/report")
def validate_configuration(config_id: UUID, db: DatabaseSession, user: Customer):
    row = service.find_private(db, Configuration, user.id, config_id)
    return service.configuration_report(db, row, service.members(db, row))


@router.post("/configurations/{config_id}/impact")
def replacement_impact(
    config_id: UUID, data: ChangeInput, db: DatabaseSession, user: Customer
):
    return service.impact(
        db, service.find_private(db, Configuration, user.id, config_id), data
    )


@router.post("/check")
def check_products(data: CheckInput, db: DatabaseSession, access: AccessCookie = None):
    user = lookup_user(db, access) if access and data.include_owned else None
    return service.check_products(db, data, user.id if user else None)


@router.post("/harmony")
def compare_harmony(
    data: HarmonyInput, request: Request, db: DatabaseSession, user: Customer
):
    items = [
        service.owned_component(service.find_private(db, OwnedProduct, user.id, key))
        for key in data.owned_product_ids
    ]
    items.extend(
        service.catalogue_component(service.canonical(db, key))
        for key in data.product_ids
    )
    if len(items) != 2 or any(
        service.category_spec(item.category).domain != "home" for item in items
    ):
        raise HTTPException(422, "Choose two furnishing products")
    identity = request.app.state.encoder.status()["identity"]
    return harmony.compare(
        db, *items, graph.records(db, service.linked_products(items)), identity
    )
