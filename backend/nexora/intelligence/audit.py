from collections import Counter
from pathlib import Path

from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from nexora.catalog.models import Product, ProductImage
from nexora.catalog.service import product_views
from nexora.catalog.specifications import validate_attributes
from nexora.intelligence.images import ImageRejected, catalogue_image


def audit_catalogue(db: Session, root: Path) -> dict:
    products = list(db.scalars(select(Product).order_by(Product.slug)))
    views = product_views(db, products)
    counts = Counter()
    hashes = {}
    visual_hashes = {}
    records = []
    for view in views:
        counts["products"] += 1
        counts[f"domain_{view['domain']}"] += 1
        issues = []
        if not view["description"].strip():
            issues.append("missing_description")
        try:
            validate_attributes(view["category"], view["attributes"])
        except Exception:
            issues.append("inconsistent_attributes")
        images = list(
            db.scalars(
                select(ProductImage)
                .where(ProductImage.product_id == view["id"])
                .order_by(ProductImage.position)
            )
        )
        if not images:
            counts["missing_images"] += 1
            issues.append("missing_image")
        image_records = []
        for row in images:
            try:
                source = catalogue_image(
                    view["slug"],
                    row.url,
                    view["synthetic"],
                    getattr(row, "content", None),
                    root,
                )
                if source is None:
                    kind = (
                        "placeholder"
                        if "placeholder" in row.url.lower()
                        else "unusable_unreviewed"
                    )
                else:
                    kind = source.provenance
                    if source.digest in hashes:
                        issues.append(f"duplicate_image_of:{hashes[source.digest]}")
                    hashes[source.digest] = view["slug"]
                    pixels = list(
                        source.image.convert("L")
                        .resize((9, 8), Image.Resampling.LANCZOS)
                        .get_flattened_data()
                    )
                    difference_hash = sum(
                        (pixels[row * 9 + col] > pixels[row * 9 + col + 1])
                        << (row * 8 + col)
                        for row in range(8)
                        for col in range(8)
                    )
                    for old_hash, old_slug in visual_hashes.items():
                        if (old_hash ^ difference_hash).bit_count() <= 4:
                            issues.append(f"possible_near_duplicate:{old_slug}")
                    visual_hashes[difference_hash] = view["slug"]
            except (ImageRejected, OSError):
                kind = "invalid"
            counts[kind] += 1
            image_records.append({"position": row.position, "classification": kind})
        if issues or image_records:
            records.append(
                {"slug": view["slug"], "issues": issues, "images": image_records}
            )
    return {
        "counts": dict(counts),
        "records": records,
        "visual_review": "Exact decoded hashes and 64-bit difference hashes flag duplicates for manual review. Association and unrelated objects need review.",
    }
