from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime
from math import isfinite
from uuid import UUID

from sqlalchemy import select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from nexora.catalog.models import Product, ProductImage
from nexora.catalog.service import product_views
from nexora.core.config import Settings
from nexora.intelligence.images import ImageRejected, catalogue_image
from nexora.intelligence.model import DIMENSION, Encoder
from nexora.intelligence.models import IndexRequest, ProductEmbedding
from nexora.intelligence.text import product_text, text_hash

INDEX_LOCK_ID = 74629104


def invalidate(db: Session, product_id: UUID, source_key: str) -> None:
    db.execute(
        update(ProductEmbedding)
        .where(
            ProductEmbedding.product_id == product_id,
            ProductEmbedding.source_key == source_key,
        )
        .values(status="stale")
    )


def save_embedding(
    db, product_id, identity, key, modality, source_hash, vector=None, failure=None
):
    values = {
        "product_id": product_id,
        "identity": identity,
        "source_key": key,
        "modality": modality,
        "source_hash": source_hash,
        "vector": vector,
        "status": "failed" if failure else "ready",
        "failure": failure,
        "generated_at": datetime.now(UTC),
    }
    db.execute(
        insert(ProductEmbedding)
        .values(**values)
        .on_conflict_do_update(
            index_elements=[
                ProductEmbedding.product_id,
                ProductEmbedding.identity,
                ProductEmbedding.source_key,
            ],
            set_={
                key: value
                for key, value in values.items()
                if key not in {"product_id", "identity", "source_key"}
            },
        )
    )


def index_batch(
    db: Session, ids: list[UUID], encoder: Encoder, settings: Settings
) -> Counter:
    identity = encoder.identity
    counts = Counter()
    products = list(
        db.scalars(
            select(Product)
            .where(Product.id.in_(ids), Product.status == "approved")
            .order_by(Product.id)
            .with_for_update()
        )
    )
    views = product_views(db, products)
    pending_text = []
    pending_images = []
    for view in views:
        product_id = view["id"]
        existing = {
            item.source_key: item
            for item in db.scalars(
                select(ProductEmbedding).where(
                    ProductEmbedding.product_id == product_id,
                    ProductEmbedding.identity == identity,
                )
            )
        }
        text = product_text(view)
        digest = text_hash(text)
        current = existing.get("text")
        if not current or current.source_hash != digest or current.status != "ready":
            pending_text.append((product_id, "text", digest, text))
        else:
            counts["reused"] += 1
        seen = {"text"}
        seen_digests = set()
        for row in db.scalars(
            select(ProductImage)
            .where(ProductImage.product_id == product_id)
            .order_by(ProductImage.position)
        ):
            key = str(row.id)
            try:
                source = catalogue_image(
                    view["slug"],
                    row.url,
                    view["synthetic"],
                    row.content,
                    settings.catalogue_images,
                )
            except (ImageRejected, OSError):
                counts["invalid_images"] += 1
                seen.add(key)
                save_embedding(
                    db,
                    product_id,
                    identity,
                    key,
                    "image",
                    text_hash(row.url),
                    failure="image_invalid",
                )
                continue
            if source is None:
                counts["excluded_images"] += 1
                continue
            if source.digest in seen_digests:
                counts["duplicate_images"] += 1
                continue
            seen_digests.add(source.digest)
            seen.add(key)
            current = existing.get(key)
            if (
                not current
                or current.source_hash != source.digest
                or current.status != "ready"
            ):
                pending_images.append((product_id, key, source.digest, source.image))
            else:
                counts["reused"] += 1
        for key, item in existing.items():
            if key not in seen:
                item.status = "stale"
    for modality, rows, embed in (
        ("text", pending_text, encoder.text),
        ("image", pending_images, encoder.images),
    ):
        for start in range(0, len(rows), 8):
            batch = rows[start : start + 8]
            try:
                vectors = embed([row[3] for row in batch])
                if len(vectors) != len(batch):
                    raise ValueError("Invalid embedding batch length")
                if any(
                    len(vector) != DIMENSION
                    or not all(isfinite(value) for value in vector)
                    or abs(sum(value * value for value in vector) - 1) > 0.01
                    for vector in vectors
                ):
                    raise ValueError("Nonfinite or unnormalized vector")
            except Exception:
                for product_id, key, digest, _ in batch:
                    # Preserve the previous row when the source is unchanged and valid.
                    save_embedding(
                        db,
                        product_id,
                        identity,
                        key,
                        modality,
                        digest,
                        failure="inference_failed",
                    )
                    counts["failed"] += 1
                continue
            for (product_id, key, digest, _), vector in zip(
                batch, vectors, strict=True
            ):
                save_embedding(
                    db, product_id, identity, key, modality, digest, vector=vector
                )
                counts[modality] += 1
    return counts


def request_reindex(db: Session) -> None:
    db.execute(insert(IndexRequest).values(status="pending").on_conflict_do_nothing())


def consume_reindex(db: Session) -> bool:
    row = db.scalar(
        select(IndexRequest)
        .where(IndexRequest.status == "pending")
        .order_by(IndexRequest.created_at, IndexRequest.id)
        .with_for_update(skip_locked=True)
        .limit(1)
    )
    if row is None:
        return False
    row.status = "processed"
    row.processed_at = datetime.now(UTC)
    return True


def index_catalogue(
    factory,
    encoder: Encoder,
    settings: Settings,
    *,
    on_batch: Callable[[], None] | None = None,
) -> dict:
    with factory() as lock_db:
        acquired = bool(
            lock_db.scalar(select(text(f"pg_try_advisory_lock({INDEX_LOCK_ID})")))
        )
        if not acquired:
            return {"skipped_locked": 1}
        try:
            with factory() as db:
                ids = list(
                    db.scalars(
                        select(Product.id)
                        .where(Product.status == "approved")
                        .order_by(Product.id)
                    )
                )
            counts = Counter()
            for start in range(0, len(ids), 8):
                with factory.begin() as db:
                    counts.update(
                        index_batch(db, ids[start : start + 8], encoder, settings)
                    )
                if on_batch is not None:
                    on_batch()
            return dict(counts)
        finally:
            lock_db.execute(select(text(f"pg_advisory_unlock({INDEX_LOCK_ID})")))
