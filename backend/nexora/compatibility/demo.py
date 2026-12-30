"""Links between demo products, each explained by what the two products publish."""

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from nexora.catalog.demo import demo_products
from nexora.catalog.models import Product
from nexora.compatibility.models import Relationship

LOOKS = ("style", "material", "colour")
COMPLEMENTS = {
    "tables": ("chairs", "lighting", "shelves"),
    "beds": ("lighting", "wardrobes"),
    "sofas": ("rugs", "lighting"),
    "chairs": ("rugs",),
    "shelves": ("decorative-accessories",),
}
# The specification that has to match before one part can stand in for another.
SAME_USE = {
    "graphics-cards": ("memory_gb", "{} GB of memory"),
    "monitors": ("diagonal_in", "{}-inch screen"),
    "chairs": ("seat_height_cm", "{} cm seat height"),
    "sofas": ("seats", "room for {}"),
}


def seed_links(db: Session) -> int:
    catalogue: dict[str, list[dict]] = {}
    for item in demo_products():
        catalogue.setdefault(item["category"], []).append(item)
    links = []

    for category, partners in COMPLEMENTS.items():
        for item in catalogue[category]:
            for partner in partners:
                shared = {
                    other["slug"]: [
                        f"{key} ({item['attributes'][key].lower()})"
                        for key in LOOKS
                        if item["attributes"][key] == other["attributes"][key]
                    ]
                    for other in catalogue[partner]
                }
                best = max(shared, key=lambda slug: len(shared[slug]))
                if shared[best]:
                    links.append(
                        (
                            item["slug"],
                            best,
                            "complements",
                            f"Both have the same {', '.join(shared[best])}.",
                        )
                    )
    for category, (key, words) in SAME_USE.items():
        for index, item in enumerate(catalogue[category]):
            value = item["attributes"][key]
            match = next(
                (
                    other
                    for other in catalogue[category][index + 1 :]
                    if other["attributes"][key] == value
                ),
                None,
            )
            if match:
                links.append(
                    (
                        item["slug"],
                        match["slug"],
                        "alternative_to",
                        f"Both have {words.format(value)}.",
                    )
                )
    for item in catalogue["processors"]:
        socket = item["attributes"]["socket"]
        cooler = next(
            other
            for other in catalogue["cooling-systems"]
            if other["attributes"]["socket"] == socket
        )
        links.append(
            (
                item["slug"],
                cooler["slug"],
                "optional_accessory",
                f"This cooler is made for the {socket} socket that the processor uses.",
            )
        )

    ids = dict(
        db.execute(select(Product.slug, Product.id).where(Product.synthetic)).all()
    )
    for source, target, kind, explanation in links:
        db.execute(
            insert(Relationship)
            .values(
                source_id=ids[source],
                target_id=ids[target],
                kind=kind,
                explanation=explanation,
            )
            .on_conflict_do_nothing(
                index_elements=[
                    Relationship.source_id,
                    Relationship.target_id,
                    Relationship.kind,
                ]
            )
        )
    return len(links)
