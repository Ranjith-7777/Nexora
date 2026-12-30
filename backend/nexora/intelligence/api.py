from threading import BoundedSemaphore
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import ValidationError
from sqlalchemy import func, select

from nexora.catalog.api import ApprovedSeller
from nexora.catalog.models import Product, ProductImage
from nexora.db.session import DatabaseSession
from nexora.identity.api import AccessCookie, Admin, protect_browser_requests
from nexora.identity.models import RoleName
from nexora.identity.service import lookup_user
from nexora.identity.throttle import client_ip
from nexora.intelligence.images import ImageRejected, decode_image, encode_jpeg
from nexora.intelligence.model import IntelligenceUnavailable
from nexora.intelligence.models import ProductEmbedding
from nexora.intelligence.pipeline import invalidate, request_reindex
from nexora.intelligence.retrieval import retrieve
from nexora.intelligence.scene import crop_image
from nexora.intelligence.schemas import ImageSearch, TextSearch

router = APIRouter(prefix="/api/v1", dependencies=[Depends(protect_browser_requests)])
inference_slots = BoundedSemaphore(2)


def uploaded_image(request: Request, upload: UploadFile):
    settings = request.app.state.settings
    try:
        return decode_image(
            upload.file.read(settings.image_byte_limit + 1),
            settings.image_byte_limit,
            settings.image_pixel_limit,
        )
    except ImageRejected as error:
        raise HTTPException(422, str(error)) from None
    finally:
        upload.file.close()


def guarded(callback):
    if not inference_slots.acquire(blocking=False):
        raise HTTPException(
            429, "Many people are searching right now. Try again in a moment"
        )
    try:
        return callback()
    except IntelligenceUnavailable:
        raise HTTPException(
            503,
            "Photo and sentence search is not available right now. Ordinary search still works.",
        ) from None
    finally:
        inference_slots.release()


@router.get("/intelligence/status")
def status(request: Request, db: DatabaseSession):
    model = request.app.state.encoder.status()
    statement = select(
        ProductEmbedding.modality, ProductEmbedding.status, func.count()
    ).group_by(ProductEmbedding.modality, ProductEmbedding.status)
    counts = (
        db.execute(
            statement.where(ProductEmbedding.identity == model["identity"])
        ).all()
        if model["identity"]
        else []
    )
    return {
        "model": model,
        "embeddings": [
            {"modality": mode, "status": status, "count": count}
            for mode, status, count in counts
        ],
        "approved_products": db.scalar(
            select(func.count())
            .select_from(Product)
            .where(Product.status == "approved")
        ),
        "scene_failed": request.app.state.detector.failed,
    }


@router.post("/intelligence/text")
def text_search(data: TextSearch, request: Request, db: DatabaseSession):
    request.app.state.intelligence_throttle.acquire(client_ip(request))
    return guarded(
        lambda: retrieve(
            db, request.app.state.encoder, data, query=data.query, method=data.method
        )
    )


@router.post("/intelligence/image")
def image_search(
    request: Request,
    db: DatabaseSession,
    image: Annotated[UploadFile, File()],
    filters: Annotated[str, Form()] = "{}",
):
    request.app.state.intelligence_throttle.acquire(client_ip(request))
    if len(filters) > 5000:
        raise HTTPException(422, "Search filters are too large")
    try:
        data = ImageSearch.model_validate_json(filters)
    except (ValidationError, ValueError):
        raise HTTPException(422, "Invalid image search filters") from None
    picture = uploaded_image(request, image)
    if data.crop:
        try:
            picture = crop_image(picture, data.crop)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
    return guarded(
        lambda: retrieve(
            db,
            request.app.state.encoder,
            data,
            query=data.query,
            image=picture,
            image_weight=data.image_weight,
            fusion=data.fusion,
        )
    )


@router.post("/intelligence/scene")
def scene(request: Request, image: Annotated[UploadFile, File()]):
    request.app.state.intelligence_throttle.acquire(client_ip(request))
    picture = uploaded_image(request, image)
    objects = guarded(lambda: request.app.state.detector.detect(picture))
    return {
        "objects": objects,
        "notice": "Estimated categories and colours. Correct crops and supply measurements explicitly.",
    }


@router.post("/admin/intelligence/reindex", status_code=202)
def reindex(request: Request, db: DatabaseSession, _admin: Admin):
    if not request.app.state.settings.intelligence_enabled:
        raise HTTPException(503, "Photo and sentence search is switched off")
    request_reindex(db)
    return {"status": "requested"}


@router.post("/seller/products/{product_id}/upload-image", status_code=201)
def upload_product_image(
    product_id: UUID,
    request: Request,
    db: DatabaseSession,
    seller: ApprovedSeller,
    image: Annotated[UploadFile, File()],
    alt_text: Annotated[str, Form(min_length=2, max_length=160)],
):
    picture = uploaded_image(request, image)
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.owner_id == seller.id)
        .with_for_update()
    )
    if product is None:
        raise HTTPException(404, "Product not found")
    positions = list(
        db.scalars(
            select(ProductImage.position).where(ProductImage.product_id == product_id)
        )
    )
    if len(positions) >= 6:
        raise HTTPException(409, "A product supports up to six images")
    row_id = uuid4()
    url = f"/api/v1/catalog/images/{row_id}"
    db.add(
        ProductImage(
            id=row_id,
            product_id=product_id,
            position=max(positions, default=-1) + 1,
            url=url,
            alt_text=alt_text.strip(),
            content=encode_jpeg(picture),
        )
    )
    if product.status != "archived":
        product.status = "pending"
    return {"url": url, "alt_text": alt_text.strip(), "status": product.status}


@router.get("/catalog/images/{image_id}")
def product_image(image_id: UUID, db: DatabaseSession, access: AccessCookie = None):
    record = db.execute(
        select(ProductImage, Product).join(Product).where(ProductImage.id == image_id)
    ).one_or_none()
    if record is None:
        raise HTTPException(404, "Image not found")
    row, product = record
    if product.status != "approved":
        user = lookup_user(db, access) if access else None
        if user is None or user.role_name != RoleName.ADMIN:
            raise HTTPException(404, "Image not found")
    if row.content is None:
        raise HTTPException(404, "Image not found")
    return Response(
        row.content,
        media_type="image/jpeg",
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.delete("/seller/products/{product_id}/images/{image_id}", status_code=204)
def delete_product_image(
    product_id: UUID, image_id: UUID, db: DatabaseSession, seller: ApprovedSeller
):
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.owner_id == seller.id)
        .with_for_update()
    )
    if product is None:
        raise HTTPException(404, "Product not found")
    row = db.scalar(
        select(ProductImage).where(
            ProductImage.id == image_id, ProductImage.product_id == product_id
        )
    )
    if row is None:
        raise HTTPException(404, "Image not found")
    db.delete(row)
    if product.status != "archived":
        product.status = "pending"
    invalidate(db, product_id, str(image_id))
