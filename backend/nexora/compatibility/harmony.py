from math import sqrt

from sqlalchemy import select

from nexora.compatibility.evidence import text, tokens
from nexora.intelligence.models import ProductEmbedding

PALETTES = {
    "warm": {
        "beige",
        "brown",
        "rust",
        "terracotta",
        "cream",
        "oak",
        "walnut",
        "tan",
        "ochre",
    },
    "cool": {"blue", "navy", "teal", "green", "olive", "sage", "indigo"},
    "neutral": {"white", "black", "grey", "gray", "charcoal", "ivory", "silver"},
}
COMPLEMENTS = [
    {"blue", "orange"},
    {"green", "red"},
    {"navy", "mustard"},
    {"olive", "rust"},
    {"violet", "yellow"},
]


def palette(left, right):
    colours = tokens(left), tokens(right)
    if not all(colours):
        return None
    a, b = colours
    if a & b:
        return 1.0
    if any(a & group and b & group for group in PALETTES.values()):
        return 0.85
    if a & PALETTES["neutral"] or b & PALETTES["neutral"]:
        return 0.8
    if any(a & pair and b & pair for pair in COMPLEMENTS):
        return 0.8
    if a <= set.union(*PALETTES.values(), *COMPLEMENTS) and b <= set.union(
        *PALETTES.values(), *COMPLEMENTS
    ):
        return 0.35
    return None


def equal(left, right):
    return (
        None
        if text(left) is None or text(right) is None
        else float(text(left) == text(right))
    )


def cosine(a, b):
    dot = sum(float(x) * float(y) for x, y in zip(a, b, strict=True))
    norm = sqrt(sum(float(x) ** 2 for x in a) * sum(float(y) ** 2 for y in b))
    return min(1.0, max(-1.0, dot / norm)) if norm else None


def similarity(db, left, right, identity):
    product_ids = (left.product_id, right.product_id)
    if not all(product_ids) or not identity:
        return {}
    vectors = {}
    for key, modality, vector in db.execute(
        select(
            ProductEmbedding.product_id,
            ProductEmbedding.modality,
            ProductEmbedding.vector,
        ).where(
            ProductEmbedding.product_id.in_(product_ids),
            ProductEmbedding.identity == identity,
            ProductEmbedding.status == "ready",
        )
    ):
        vectors.setdefault((key, modality), []).append(vector)
    result = {}
    for modality in ("image", "text"):
        first, second = (vectors.get((key, modality), []) for key in product_ids)
        scores = [
            score for a in first for b in second if (score := cosine(a, b)) is not None
        ]
        if scores:
            result[modality] = round(sum(scores) / len(scores), 4)
    return result


def compare(db, left, right, edges, identity):
    components = []
    for key, weight, evaluate, explanation in (
        ("colour", 0.30, palette, "Matching, analogous, neutral, or paired colours."),
        ("material", 0.15, equal, "Consistency of declared material."),
        ("texture", 0.10, equal, "Consistency of declared texture."),
        ("style", 0.25, equal, "Consistency of declared interior style."),
    ):
        first, second = left.attributes.get(key), right.attributes.get(key)
        components.append(
            {
                "feature": key,
                "score": evaluate(first, second),
                "weight": weight,
                "evidence": [first, second],
                "explanation": explanation,
            }
        )
    pair = {left.product_id, right.product_id}
    curation = [
        edge.explanation
        for edge in edges
        if {edge.source_id, edge.target_id} == pair and edge.kind == "complements"
    ]
    components.append(
        {
            "feature": "curated_complement",
            "score": 1.0 if curation else None,
            "weight": 0.10,
            "evidence": curation,
            "explanation": "Explicit curated complementary relationship.",
        }
    )
    signals = similarity(db, left, right, identity)
    visual = signals.get("image")
    components.append(
        {
            "feature": "visual_similarity",
            "score": None if visual is None else (1 + visual) / 2,
            "weight": 0.10,
            "evidence": visual,
            "explanation": "Image cosine measures visual resemblance and contributes only one feature.",
        }
    )
    known = [row for row in components if row["score"] is not None]
    coverage = sum(row["weight"] for row in known)
    return {
        "score": round(sum(row["score"] * row["weight"] for row in known) / coverage, 4)
        if coverage
        else None,
        "evidence_coverage": round(coverage, 2),
        "components": components,
        "embedding_similarity": signals,
        "model_identity": identity if signals else None,
    }
