"""Lexical evidence for ranking already-eligible products."""

import re
from collections import Counter
from functools import lru_cache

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

# Product-purpose descriptions are catalogue taxonomy metadata. They provide
# a semantic category prior even where the query contains no product noun.
PURPOSES = {
    "processors": "A CPU executes program instructions, arithmetic and general computing tasks.",
    "graphics-cards": "A GPU produces graphics, accelerates video, machine learning and game rendering.",
    "motherboards": "The main printed circuit board connects chips, expansion cards, memory and ports.",
    "ram": "Volatile working memory holds active programs and temporary data during operation.",
    "storage": "A permanent data drive holds files, installed software and the operating system.",
    "power-supplies": "An electrical converter delivers regulated power to computer components.",
    "cabinets": "A protective computer housing mounts internal hardware and provides ventilation.",
    "cooling-systems": "Thermal management removes heat from electronic hardware with fans or liquid cooling.",
    "monitors": "An electronic display presents text, photos and moving pictures to the user.",
    "peripherals": "Input devices let a user enter text, move a pointer and control a computer.",
    "beds": "Bedroom furniture supports a mattress and provides a place to rest overnight.",
    "sofas": "Upholstered living room furniture accommodates multiple seated people.",
    "tables": "A raised horizontal furniture surface supports work, meals or other activities.",
    "chairs": "Individual seating furniture supports a person's seated posture.",
    "wardrobes": "Tall enclosed furniture organizes garments and personal belongings.",
    "rugs": "A textile floor covering provides insulation, cushioning and visual decoration.",
    "lighting": "A fixture or portable electric light illuminates indoor activities and spaces.",
    "shelves": "Open horizontal tiers organize and display objects above the floor.",
    "decorative-accessories": "Small ornamental home objects embellish furniture and interior spaces.",
}


@lru_cache(maxsize=4)
def purpose_vectors(encoder, identity):
    return dict(zip(PURPOSES, encoder.text(list(PURPOSES.values())), strict=True))


def functional_intent(encoder, identity, vector, categories):
    scores = sorted(
        (
            (sum(a * b for a, b in zip(vector, prototype, strict=True)), category)
            for category, prototype in purpose_vectors(encoder, identity).items()
            if category in categories
        ),
        reverse=True,
    )
    if len(scores) < 2 or scores[0][0] - scores[1][0] < 0.015:
        return None
    return scores[0][1]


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
