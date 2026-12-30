import os
from io import BytesIO
from pathlib import Path
from threading import enumerate as active_threads

import pytest
from httpx import ASGITransport, AsyncClient
from PIL import Image
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, sessionmaker

from nexora.catalog.demo import demo_attributes, seed_demo
from nexora.catalog.models import Product
from nexora.core.config import Settings
from nexora.intelligence.images import ImageRejected, catalogue_image, decode_image
from nexora.intelligence.model import OpenClipEncoder
from nexora.intelligence.models import IndexRequest, ProductEmbedding
from nexora.intelligence.pipeline import (
    INDEX_LOCK_ID,
    index_batch,
    index_catalogue,
    request_reindex,
)
from nexora.intelligence.retrieval import retrieve
from nexora.intelligence.scene import SceneDetector, crop_image
from nexora.intelligence.schemas import SearchFilters
from nexora.intelligence.worker import run as run_index_worker
from nexora.main import create_app
from tests.test_identity import PASSWORD
from tests.test_marketplace import approve, product
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market


class ControlledEncoder:
    """Explicit unit-test double; production only uses OpenClipEncoder."""

    identity = "controlled-test-vector-v1"

    def text(self, values):
        return [[1.0, *([0.0] * 511)] for _ in values]

    def images(self, values):
        return [[0.0, 1.0, *([0.0] * 510)] for _ in values]


def image_data():
    image = Image.new("RGB", (24, 24), "green")
    output = BytesIO()
    image.save(output, "PNG")
    return output.getvalue()


def test_safe_image_decoder():
    assert decode_image(image_data()).size == (24, 24)
    with pytest.raises(ImageRejected):
        decode_image(image_data(), byte_limit=3)
    with pytest.raises(ImageRejected):
        decode_image(image_data(), pixel_limit=5)
    with pytest.raises(ImageRejected):
        decode_image(b"corrupt")
    with pytest.raises(ValueError):
        crop_image(decode_image(image_data()), [0.5, 0, 0.2, 1])
    assert (
        catalogue_image("fake", "https://127.0.0.1/private", False, None, Path("."))
        is None
    )
    assert catalogue_image("fake", "/demo/chair.jpg", True, None, Path(".")) is None


@pytest.mark.anyio
async def test_index_idempotence_filters_and_model_separation(clients, test_engine):
    factory = sessionmaker(test_engine)
    with factory.begin() as db:
        seed_demo(db)
    encoder = ControlledEncoder()
    settings = Settings()
    assert index_catalogue(factory, encoder, settings) == {"text": 208, "image": 210}
    assert index_catalogue(factory, encoder, settings) == {"reused": 418}
    with factory() as db:
        result = retrieve(
            db,
            encoder,
            SearchFilters(category="chairs", maximum="5000"),
            query="coding chair",
        )
        assert result["total"] > 0
        assert all(
            item["category"] == "chairs" and float(item["from_price"]) <= 5000
            for item in result["items"]
        )
        visual = retrieve(
            db, encoder, SearchFilters(), image=decode_image(image_data())
        )
        # Every demo product has a picture; seven of the 208 are out of stock.
        assert visual["total"] == 201
        composed = retrieve(
            db,
            encoder,
            SearchFilters(category="chairs"),
            query="wood chair",
            image=decode_image(image_data()),
        )
        assert composed["total"] == 12
        assert {item["slug"] for item in composed["items"]} == {
            f"demo-chairs-{i:02}" for i in range(1, 13)
        }
        encoder.identity = "another-model"
        assert retrieve(db, encoder, SearchFilters(), query="chair")["total"] == 0


@pytest.mark.anyio
async def test_upload_authorization_invalidation_and_graceful_failure(
    market, test_engine
):
    seller, buyer = market["seller1"], market["buyer1"]
    item = await product(market)
    await approve(market, item)
    factory = sessionmaker(test_engine)
    encoder = ControlledEncoder()
    assert index_catalogue(factory, encoder, Settings())["text"] == 1
    assert (await buyer.post("/api/v1/admin/intelligence/reindex")).status_code == 403
    assert (
        await buyer.post("/api/v1/intelligence/text", json={"query": "chair"})
    ).status_code == 503
    assert (await buyer.get("/api/v1/catalog/products")).status_code == 200
    malformed = await buyer.post(
        "/api/v1/intelligence/image",
        files={"image": ("../../bad.jpg", b"corrupt", "image/jpeg")},
    )
    assert malformed.status_code == 422
    invalid = await seller.post(
        f"/api/v1/seller/products/{item['id']}/upload-image",
        files={"image": ("../../fake.png", image_data(), "image/png")},
        data={"alt_text": "Test photo"},
    )
    assert invalid.status_code == 201, invalid.text
    with Session(test_engine) as db:
        assert db.scalar(select(ProductEmbedding.status)) == "ready"
    assert (await buyer.get(invalid.json()["url"])).status_code == 404
    await approve(market, item)
    assert (await buyer.get(invalid.json()["url"])).status_code == 200
    assert index_catalogue(factory, encoder, Settings()) == {"reused": 1, "image": 1}
    updated = await seller.put(
        f"/api/v1/seller/products/{item['id']}/description",
        json={"description": "An updated processor description"},
    )
    assert updated.status_code == 200
    with Session(test_engine) as db:
        assert dict(
            db.execute(select(ProductEmbedding.modality, ProductEmbedding.status)).all()
        ) == {
            "text": "stale",
            "image": "ready",
        }
    await approve(market, item)
    assert index_catalogue(factory, encoder, Settings()) == {"text": 1, "reused": 1}
    with Session(test_engine) as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(ProductEmbedding)
                .where(ProductEmbedding.status == "ready")
            )
            == 2
        )


@pytest.mark.skipif(
    os.getenv("NEXORA_REAL_MODEL_TESTS") != "1",
    reason="enable the downloaded CPU checkpoint explicitly",
)
@pytest.mark.anyio
async def test_real_openclip_and_scene(market, test_engine):
    settings = Settings(intelligence_enabled=True)
    encoder = OpenClipEncoder(settings)
    picture = decode_image(Path("frontend/public/demo/chair.jpg").read_bytes())
    text = encoder.text(["a wooden dining chair"])[0]
    image = encoder.images([picture])[0]
    assert len(text) == len(image) == 512
    assert abs(sum(x * x for x in image) - 1) < 0.001
    assert abs(sum(x * x for x in text) - 1) < 0.001
    scene = decode_image(Path("frontend/public/marketplace-cover.jpg").read_bytes())
    detections = SceneDetector(settings).detect(scene)
    assert isinstance(detections, list)
    assert any(item["category"] == "chairs" for item in detections)
    with Session(test_engine) as db, db.begin():
        seed_demo(db)
        ids = list(
            db.scalars(
                select(Product.id).where(
                    Product.slug.in_(["demo-chairs-01", "demo-graphics-cards-01"])
                )
            )
        )
        counts = index_batch(db, ids, encoder, settings)
        assert counts == {"text": 2, "image": 2}
    with Session(test_engine) as db:
        for query, reference in (
            ("wood chair", None),
            ("", picture),
            ("upholstered chair", picture),
        ):
            results = retrieve(
                db,
                encoder,
                SearchFilters(category="chairs", maximum="5000"),
                query=query,
                image=reference,
            )
            assert results["items"][0]["slug"] == "demo-chairs-01"
            assert results["items"][0]["evidence"]["eligible_offers"] > 0
    with Session(test_engine) as db, db.begin():
        from nexora.compatibility.harmony import compare
        from nexora.compatibility.service import canonical, catalogue_component

        second = db.scalar(select(Product.id).where(Product.slug == "demo-chairs-02"))
        first = db.scalar(select(Product.id).where(Product.slug == "demo-chairs-01"))
        assert index_batch(db, [second], encoder, settings) == {"text": 1, "image": 1}
        pair = [catalogue_component(canonical(db, key)) for key in (first, second)]
        harmony = compare(db, *pair, [], encoder.identity)
        assert harmony["embedding_similarity"].keys() == {"text", "image"}
        assert -1 <= harmony["embedding_similarity"]["text"] <= 1
    uploaded = await product(
        market,
        name="Reviewed wooden chair",
        sku="TEST-CHAIR-100",
        category="chairs",
        attributes=demo_attributes("chairs", 1),
    )
    seller = market["seller1"]
    response = await seller.post(
        f"/api/v1/seller/products/{uploaded['id']}/upload-image",
        files={
            "image": (
                "chair.jpg",
                Path("frontend/public/demo/chair.jpg").read_bytes(),
                "image/jpeg",
            )
        },
        data={"alt_text": "Wooden chair for integration testing"},
    )
    assert response.status_code == 201
    await approve(market, uploaded)
    from uuid import UUID

    product_id = UUID(uploaded["id"])
    with Session(test_engine) as db, db.begin():
        assert index_batch(db, [product_id], encoder, settings) == {
            "text": 1,
            "image": 1,
        }
        original_hash = db.scalar(
            select(ProductEmbedding.source_hash).where(
                ProductEmbedding.product_id == product_id,
                ProductEmbedding.modality == "text",
            )
        )
    assert (
        await seller.put(
            f"/api/v1/seller/products/{product_id}/description",
            json={
                "description": "An updated natural wood dining chair with olive upholstery"
            },
        )
    ).status_code == 200
    await approve(market, uploaded)
    with Session(test_engine) as db, db.begin():
        assert index_batch(db, [product_id], encoder, settings) == {
            "text": 1,
            "reused": 1,
        }
        assert (
            db.scalar(
                select(ProductEmbedding.source_hash).where(
                    ProductEmbedding.product_id == product_id,
                    ProductEmbedding.modality == "text",
                )
            )
            != original_hash
        )


@pytest.mark.anyio
async def test_standalone_intelligence_worker_reindex_and_advisory_lock(
    market, test_engine, tmp_path
):
    item = await product(market)
    await approve(market, item)
    app = create_app(Settings(environment="test", intelligence_enabled=True))
    app.state.session_factory = sessionmaker(test_engine, expire_on_commit=False)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://127.0.0.1:5173",
            headers={
                "Origin": "http://127.0.0.1:5173",
                "X-Nexora-Request": "1",
            },
        ) as admin_client,
    ):
        assert not any(
            thread.name == "catalogue-embeddings" for thread in active_threads()
        )
        assert (
            await admin_client.post(
                "/api/v1/auth/login",
                json={"email": "admin@example.com", "password": PASSWORD},
            )
        ).status_code == 200
        assert (
            await admin_client.post("/api/v1/admin/intelligence/reindex")
        ).status_code == 202
        assert (
            await admin_client.post("/api/v1/admin/intelligence/reindex")
        ).status_code == 202
    with Session(test_engine) as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(IndexRequest)
                .where(IndexRequest.status == "pending")
            )
            == 1
        )
    factory = sessionmaker(test_engine)
    encoder = ControlledEncoder()
    settings = Settings(intelligence_enabled=True)
    with Session(test_engine) as lock_db:
        assert lock_db.scalar(select(text(f"pg_try_advisory_lock({INDEX_LOCK_ID})")))
        try:
            assert index_catalogue(factory, encoder, settings) == {"skipped_locked": 1}
        finally:
            lock_db.execute(select(text(f"pg_advisory_unlock({INDEX_LOCK_ID})")))
    run_index_worker(
        factory,
        encoder,
        settings,
        once=True,
        heartbeat_path=tmp_path / "index-hb",
    )
    with Session(test_engine) as db, db.begin():
        assert (
            db.scalar(
                select(func.count())
                .select_from(IndexRequest)
                .where(IndexRequest.status == "pending")
            )
            == 0
        )
        assert (
            db.scalar(
                select(func.count())
                .select_from(IndexRequest)
                .where(IndexRequest.status == "processed")
            )
            == 1
        )
        assert (
            db.scalar(
                select(func.count())
                .select_from(ProductEmbedding)
                .where(ProductEmbedding.status == "ready")
            )
            == 1
        )
        request_reindex(db)
        request_reindex(db)
        assert (
            db.scalar(
                select(func.count())
                .select_from(IndexRequest)
                .where(IndexRequest.status == "pending")
            )
            == 1
        )
