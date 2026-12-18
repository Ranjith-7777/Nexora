import re
from collections import defaultdict
from decimal import Decimal, InvalidOperation
from math import sqrt

from sqlalchemy import func, select

from nexora.catalog.models import Category, ProductAttribute
from nexora.catalog.service import catalogue_statement, product_views
from nexora.intelligence.lexical import (
    attribute_scores,
    category_intent,
    full_text,
    functional_probabilities,
)
from nexora.intelligence.models import ProductEmbedding
from nexora.intelligence.text import product_text


def fused_vector(image, text, weight):
    values = [weight * a + (1 - weight) * b for a, b in zip(image, text, strict=True)]
    norm = sqrt(sum(value * value for value in values))
    return [value / norm for value in values] if norm else image


def vector_scores(db, ids, identity, vector, modality, candidate_limit=250):
    if not ids:
        return {}
    id_set = set(ids)
    distance = ProductEmbedding.vector.cosine_distance(vector)
    if len(ids) <= 64:
        return dict(
            db.execute(
                select(ProductEmbedding.product_id, func.max(1 - distance))
                .where(
                    ProductEmbedding.product_id.in_(ids),
                    ProductEmbedding.identity == identity,
                    ProductEmbedding.status == "ready",
                    ProductEmbedding.vector.is_not(None),
                    ProductEmbedding.modality == modality,
                )
                .group_by(ProductEmbedding.product_id)
            ).all()
        )
    # Use cosine_distance ORDER BY + LIMIT so pgvector HNSW index can serve candidates.
    rows = db.execute(
        select(ProductEmbedding.product_id, (1 - distance).label("sim"))
        .where(
            ProductEmbedding.identity == identity,
            ProductEmbedding.status == "ready",
            ProductEmbedding.vector.is_not(None),
            ProductEmbedding.modality == modality,
        )
        .order_by(distance)
        .limit(max(candidate_limit, len(ids) * (2 if modality == "image" else 1)))
    ).all()
    scores = {}
    for product_id, sim in rows:
        if product_id in id_set:
            prev = scores.get(product_id)
            if prev is None or sim > prev:
                scores[product_id] = sim
    return scores


def keyword_score(query, text):
    words = set(re.findall(r"[a-z0-9]+", query.lower()))
    return (
        len(words & set(re.findall(r"[a-z0-9]+", text.lower()))) / len(words)
        if words
        else 0.0
    )


def retrieve(
    db,
    encoder,
    filters,
    query="",
    image=None,
    image_weight=0.65,
    method="functional",
    fusion="score",
    image_catalogue=None,
):
    statement, _ = catalogue_statement(
        db,
        search="",
        category=filters.category,
        domain=filters.domain,
        minimum=filters.minimum,
        maximum=filters.maximum,
        available=True,
        filters=filters.attributes,
    )
    rows = db.execute(statement).all()
    row_ids = [row[0].id for row in rows]
    attrs_by_product = defaultdict(dict)
    if row_ids:
        for attr in db.scalars(
            select(ProductAttribute).where(ProductAttribute.product_id.in_(row_ids))
        ):
            attrs_by_product[attr.product_id][attr.name] = attr.value
    cat_ids = {row[0].category_id for row in rows}
    categories = (
        dict(
            db.execute(
                select(Category.id, Category.slug).where(Category.id.in_(cat_ids))
            ).all()
        )
        if cat_ids
        else {}
    )
    eligible = {}
    offer_counts = {}
    product_rows = {}
    prices = {}
    for product, price, offer_count in rows:
        attrs = attrs_by_product[product.id]
        try:
            if any(
                Decimal(attrs.get(key, "0")) < value
                for key, value in filters.minimum_dimensions_cm.items()
            ):
                continue
        except (ValueError, TypeError, InvalidOperation):
            continue
        eligible[product.id] = {
            "id": product.id,
            "slug": product.slug,
            "name": product.name,
            "description": product.description,
            "category": categories[product.category_id],
            "synthetic": product.synthetic,
            "attributes": attrs,
        }
        offer_counts[product.id] = offer_count
        product_rows[product.id] = product
        prices[product.id] = price

    identity = encoder.identity
    text_vector = encoder.text([query])[0] if query else None
    image_vector = encoder.images([image])[0] if image is not None else None
    ids = list(eligible)
    semantic = (
        vector_scores(db, ids, identity, text_vector, "text") if text_vector else {}
    )
    image_ids = (
        ids
        if image_catalogue is None
        else [key for key in ids if eligible[key]["slug"] in image_catalogue]
    )
    visual = (
        vector_scores(db, image_ids, identity, image_vector, "image")
        if image_vector
        else {}
    )
    refinement = (
        vector_scores(db, image_ids, identity, text_vector, "image")
        if image_vector and text_vector
        else {}
    )
    mixed = (
        vector_scores(
            db,
            image_ids,
            identity,
            fused_vector(image_vector, text_vector, image_weight),
            "image",
        )
        if fusion == "embedding" and image_vector and text_vector
        else {}
    )
    candidates = visual.keys() if image_vector else semantic.keys()
    adaptive = method in {"adaptive", "functional"}
    inferred = category_intent(query) if adaptive else None
    inferred_from = "product_noun" if inferred else None
    category_probs = {}
    if method == "functional" and text_vector and not inferred and not image_vector:
        category_probs = functional_probabilities(
            encoder,
            identity,
            text_vector,
            {view["category"] for view in eligible.values()},
        )
        if category_probs:
            top_cat, top_prob = max(category_probs.items(), key=lambda item: item[1])
            if top_prob >= 0.10:
                inferred = top_cat
                inferred_from = "semantic_purpose"
    text_rank = full_text(db, ids, query) if adaptive and query else {}
    structured = attribute_scores(query, eligible) if adaptive and query else {}
    semantic_rank = {
        key: position
        for position, key in enumerate(
            sorted(semantic, key=lambda key: (-semantic[key], eligible[key]["slug"])), 1
        )
    }
    lexical_scores = {
        key: keyword_score(query, product_text(eligible[key])) for key in candidates
    }
    lexical_rank = {
        key: position
        for position, key in enumerate(
            sorted(
                lexical_scores,
                key=lambda key: (-lexical_scores[key], eligible[key]["slug"]),
            ),
            1,
        )
        if lexical_scores[key] > 0
    }
    scored = []
    for key in candidates:
        view = eligible[key]
        lexical = lexical_scores[key]
        text_score = semantic.get(key)
        image_score = visual.get(key)
        if image_vector and text_vector:
            score = (
                mixed.get(key, 0)
                if fusion == "embedding"
                else image_weight * image_score
                + (1 - image_weight) * refinement.get(key, 0)
            )
        elif image_vector:
            score = image_score
        elif method == "rrf":
            score = 1 / (60 + semantic_rank[key]) + (
                1 / (60 + lexical_rank[key]) if key in lexical_rank else 0
            )
        else:
            score = (
                text_score if method == "semantic" else 0.8 * text_score + 0.2 * lexical
            )
        category_match = inferred is not None and view["category"] == inferred
        if adaptive and query:
            if inferred_from == "product_noun":
                score += 0.22 if category_match else 0.0
            elif category_probs:
                score += 0.30 * category_probs.get(view["category"], 0.0)
            score += min(0.08, 0.025 * structured.get(key, 0))
            score += min(0.05, 0.04 * float(text_rank.get(key, 0)))
        scored.append(
            {
                "id": key,
                "slug": view["slug"],
                "from_price": format(prices[key], ".2f")
                if prices.get(key) is not None
                else "0.00",
                "evidence": {
                    "score": round(score, 5),
                    "semantic_similarity": round(text_score, 5)
                    if text_score is not None
                    else None,
                    "visual_similarity": round(image_score, 5)
                    if image_score is not None
                    else None,
                    "keyword_overlap": round(lexical, 5),
                    "hard_filters_satisfied": True,
                    "matching_attributes": filters.attributes,
                    "in_stock": True,
                    "eligible_offers": offer_counts[key],
                    "inferred_category": inferred,
                    "inferred_category_source": inferred_from,
                    "inferred_category_confidence": round(
                        1.0
                        if inferred_from == "product_noun"
                        else category_probs.get(inferred, 0.0),
                        4,
                    )
                    if inferred
                    else None,
                    "category_match": category_match,
                    "full_text_rank": round(float(text_rank.get(key, 0)), 5),
                    "soft_attribute_matches": structured.get(key, 0),
                },
            }
        )
    if filters.sort == "price_asc":
        scored.sort(
            key=lambda item: (
                Decimal(item["from_price"]),
                -item["evidence"]["score"],
                item["slug"],
            )
        )
    elif filters.sort == "price_desc":
        scored.sort(
            key=lambda item: (
                -Decimal(item["from_price"]),
                -item["evidence"]["score"],
                item["slug"],
            )
        )
    else:
        scored.sort(key=lambda item: (-item["evidence"]["score"], item["slug"]))
    start = (filters.page - 1) * filters.size
    page_entries = scored[start : start + filters.size]
    hydrated = {
        view["id"]: view
        for view in product_views(
            db,
            [product_rows[entry["id"]] for entry in page_entries],
            {entry["id"]: prices[entry["id"]] for entry in page_entries},
        )
    }
    items = [
        {**hydrated[entry["id"]], "evidence": entry["evidence"]}
        for entry in page_entries
    ]
    return {
        "items": items,
        "total": len(scored),
        "page": filters.page,
        "size": filters.size,
        "eligible": len(eligible),
        "model_identity": identity,
        "notice": "Comparative changes such as darker or larger are soft preferences; use explicit filters for hard constraints.",
    }
