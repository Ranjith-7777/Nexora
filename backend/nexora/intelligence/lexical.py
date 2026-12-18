"""Lexical evidence for ranking already-eligible products."""

import re
from collections import Counter

from sqlalchemy import func, literal_column, select

from nexora.catalog.models import Product

PHRASES = {
    "processors": "cpu|processor|central processing unit",
    "graphics-cards": "gpu|graphics card|video card",
    "motherboards": "mainboard|motherboard|system board|logic board",
    "ram": "system memory|ram|memory stick|dimm",
    "storage": "ssd|nvme|hard drive|storage drive|solid state drive|storage",
    "power-supplies": "psu|power supply|power supplies",
    "cabinets": "computer chassis|pc case|desktop case|computer case|pc cabinet|tower case",
    "cooling-systems": "cpu cooler|cooling system|heatsink|heat sink|processor cooler",
    "monitors": "screen|monitor|computer display",
    "peripherals": "keyboard|keyboards|mouse|mice|trackball|peripheral",
    "beds": "bed|beds|bed frame|platform bed",
    "sofas": "sofa|sofas|couch|couches|loveseat|sectional",
    "tables": "table|tables|desk|desks|worktop|writing desk",
    "chairs": "chair|chairs|stool|stools|armchair|seat",
    "wardrobes": "wardrobe|wardrobes|armoire|clothes closet",
    "rugs": "rug|rugs|carpet|floor mat",
    "lighting": "lamp|lamps|lighting|pendant light|task light",
    "shelves": "shelf|shelves|shelving|bookcase|bookshelf",
    "decorative-accessories": "decorative object|decorative accessory|decorative accessories|vase|tray|ornament",
}


def category_intent(query):
    """Use the first explicit category mention, preferring longer phrases at a tie."""
    normalized = " ".join(re.findall(r"[a-z0-9]+", query.casefold()))
    matches = []
    for category, phrases in PHRASES.items():
        for phrase in phrases.split("|"):
            match = re.search(rf"(?<!\w){phrase}(?!\w)", normalized)
            if match:
                matches.append((match.start(), -len(phrase), category))
    return min(matches)[2] if matches else None


def full_text(db, ids, query):
    config = literal_column("'english'::regconfig")
    terms = " OR ".join(dict.fromkeys(re.findall(r"[a-zA-Z0-9]+", query)[:40]))
    if not terms or not ids:
        return {}
    tsquery = func.websearch_to_tsquery(config, terms)
    document = func.to_tsvector(
        config, Product.name.concat(" ").concat(Product.description)
    )
    return dict(
        db.execute(
            select(Product.id, func.ts_rank_cd(document, tsquery)).where(
                Product.id.in_(ids), document.bool_op("@@")(tsquery)
            )
        ).all()
    )


def attribute_scores(query, eligible):
    normalized = f" {' '.join(re.findall(r'[a-z0-9]+', query.casefold()))} "
    if re.search(r"\b(?:not|without|avoid|except)\b", normalized):
        return {}
    words = {
        value: f" {' '.join(re.findall(r'[a-z0-9]+', value.casefold()))} "
        for view in eligible.values()
        for key, value in view["attributes"].items()
        if key
        in {
            "colour",
            "material",
            "style",
            "texture",
            "socket",
            "memory_type",
            "form_factor",
        }
    }
    found = {
        key for key, value in words.items() if value.strip() and value in normalized
    }
    counts = Counter()
    for key, view in eligible.items():
        counts[key] = len(found & set(view["attributes"].values()))
    return counts
