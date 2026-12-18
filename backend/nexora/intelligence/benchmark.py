"""Reproducible category-level relevance judgments and measured retrieval."""

import argparse
import json
import math
from collections import defaultdict
from statistics import median
from time import perf_counter

from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from nexora.catalog.models import Product
from nexora.catalog.service import browse, catalogue_statement, product_views
from nexora.catalog.specifications import CATEGORIES
from nexora.core.config import Settings
from nexora.db.session import database_engine
from nexora.intelligence.images import decode_image
from nexora.intelligence.model import OpenClipEncoder
from nexora.intelligence.retrieval import retrieve
from nexora.intelligence.scene import SceneDetector, crop_image
from nexora.intelligence.schemas import SearchFilters

INTENTS = {
    "processors": "a fast CPU for compiling software",
    "graphics-cards": "a graphics card for gaming and rendering",
    "motherboards": "a mainboard for a new desktop computer",
    "ram": "system memory for multitasking",
    "storage": "fast storage for a compact workstation",
    "power-supplies": "a reliable power supply for a desktop PC",
    "cabinets": "a desktop computer chassis",
    "cooling-systems": "a quiet cooling system for a processor",
    "monitors": "a high resolution screen for coding",
    "peripherals": "a keyboard or mouse for a workstation",
    "beds": "a comfortable bed for a small bedroom",
    "sofas": "a cozy couch for a living room",
    "tables": "a minimalist wooden study table",
    "chairs": "a comfortable chair for long coding sessions",
    "wardrobes": "a wardrobe for storing clothes",
    "rugs": "a textured floor rug for a living room",
    "lighting": "warm lighting for a reading corner",
    "shelves": "storage shelving for books and ornaments",
    "decorative-accessories": "a decorative object for a bedside table",
}

# Independent phrasings deliberately omit the canonical noun in most cases.
# This cohort stays separate from the earlier category-template rephrasings.
INDEPENDENT_INTENTS = {
    "processors": "What goes into the socket to handle compiling and heavy spreadsheets?",
    "graphics-cards": "Something for improving frame rates and accelerating 3D rendering",
    "motherboards": "The board everything plugs into with room for a future upgrade",
    "ram": "Something that lets me leave many applications open at once",
    "storage": "I need one terabyte to store games and make startup faster",
    "power-supplies": "Need enough watts for the new computer build",
    "cabinets": "A ventilated enclosure for the parts of my computer",
    "cooling-systems": "Something to prevent overheating without a lot of fan noise",
    "monitors": "Something to see lots of code lines at once, sharp and easy on my eyes",
    "peripherals": "Comfortable equipment for typing and precise clicking",
    "beds": "A large place for two people to sleep at night",
    "sofas": "Seating for three people to relax and watch a movie",
    "tables": "A flat oak surface for paperwork and a laptop",
    "chairs": "Somewhere comfortable to sit for long work sessions",
    "wardrobes": "A tall enclosed place for hanging clothes",
    "rugs": "Soft woven covering to make a bare floor less cold",
    "lighting": "Warm light beside me when I read in the evenings",
    "shelves": "Tiered storage to display a row of books and ornaments",
    "decorative-accessories": "Small finishing accent to place on a nightstand",
}

GENERALIZATION_INTENTS = {
    "processors": "Fast number crunching for a budget desktop that runs simulations",
    "graphics-cards": "Make high resolution video exports finish sooner and increase gaming FPS",
    "motherboards": "Where do the expansion slots and USB headers connect?",
    "ram": "Keep my browser and virtual machines responsive at the same time",
    "storage": "A nonvolatile place for my growing photo archive and operating system",
    "power-supplies": "Convert wall electricity for the components of a gaming rig",
    "cabinets": "Something sturdy to assemble all my desktop components inside",
    "cooling-systems": "Dissipate excess warmth from the silicon chip under load",
    "monitors": "A larger view of my spreadsheets and photo editing workspace",
    "peripherals": "I want to control my PC and write messages quickly",
    "beds": "Furniture for overnight guests to lie down and rest",
    "sofas": "A shared cushioned spot in the lounge for family gatherings",
    "tables": "A raised surface to eat dinner or spread out a puzzle",
    "chairs": "One person's seat with back support for the dining area",
    "wardrobes": "Hide a collection of coats and outfits behind doors",
    "rugs": "Something patterned underneath the feet in the lounge",
    "lighting": "Brighten a dim study area after sunset",
    "shelves": "Arrange my novels in rows along a wall",
    "decorative-accessories": "A little ornament to finish the look of a room",
}

# Brand-new held-out cohort (never used for tuning taxonomy or weights).
# Queries describe user scenarios and functional needs without naming the category noun.
HOLDOUT_INTENTS = {
    "processors": "Need strong single-thread and multi-core compute for building large C++ projects",
    "graphics-cards": "Hardware to push 1440p textures and run local AI image inference faster",
    "motherboards": "Backbone circuit panel with M.2 slots and VRMs for an AM5 workstation",
    "ram": "Eliminate swap stutter when running Docker containers and a browser together",
    "storage": "Boot my OS in seconds and keep 2TB of raw project files locally",
    "power-supplies": "Clean 80-Plus Gold wattage to safely drive a high-draw desktop",
    "cabinets": "Mesh-front tower enclosure with tidy cable routing and airflow",
    "cooling-systems": "Keep silicon thermals low during long renders without loud humming",
    "monitors": "Crisp anti-glare panel for reading side-by-side diffs all day",
    "peripherals": "Tactile mechanical input and low-latency cursor tracking for long coding days",
    "beds": "A supportive sleeping setup for a minimalist master bedroom",
    "sofas": "Deep cushioned lounge piece where four friends can sit comfortably",
    "tables": "Sturdy solid-wood work surface with legroom for a dual-screen setup",
    "chairs": "Supportive posture seating so my lower back does not ache after eight hours",
    "wardrobes": "Floor-standing closet with doors to keep winter jackets dust-free",
    "rugs": "Textured woven underfoot accent to define the seating zone on hardwood",
    "lighting": "Soft warm glow on the side table for late-night reading without glare",
    "shelves": "Vertical open rack to store hardcovers, vinyl records, and small planters",
    "decorative-accessories": "Minimalist ceramic centerpiece to style an entryway console",
}


def metrics(answers, relevant):
    hits = [int(answer in relevant) for answer in answers[:10]]
    ideal5 = sum(1 / math.log2(index + 2) for index in range(min(5, len(relevant))))
    ideal10 = sum(1 / math.log2(index + 2) for index in range(min(10, len(relevant))))
    return {
        "precision@1": sum(hits[:1]),
        "precision@5": sum(hits[:5]) / 5,
        "recall@5": sum(hits[:5]) / len(relevant) if relevant else 0,
        "recall@10": sum(hits) / len(relevant) if relevant else 0,
        "mrr": next((1 / (index + 1) for index, hit in enumerate(hits) if hit), 0),
        "ndcg@5": sum(hit / math.log2(index + 2) for index, hit in enumerate(hits[:5]))
        / ideal5
        if ideal5
        else 0,
        "ndcg@10": sum(hit / math.log2(index + 2) for index, hit in enumerate(hits))
        / ideal10
        if ideal10
        else 0,
    }


def dataset(db):
    views = product_views(
        db, list(db.scalars(select(Product).where(Product.status == "approved")))
    )
    by_category = defaultdict(list)
    for view in views:
        by_category[view["category"]].append(view["slug"])
    records = []
    for category, intent in INTENTS.items():
        name = CATEGORIES[category].name.lower()
        phrases = [
            (name, "keyword"),
            (intent, "semantic"),
            (f"Looking for {intent}", "semantic"),
            (f"Show me options for {intent}", "semantic"),
            (f"I want to buy {intent}", "semantic"),
        ]
        for index, (query, modality) in enumerate(phrases):
            records.append(
                {
                    "id": f"{category}-{index}",
                    "modality": modality,
                    "text": query,
                    "reference": None,
                    "relevant": sorted(by_category[category]),
                    "filters": {},
                    "judgment": "Canonical category membership; category-level coarse relevance, not product preference",
                    "difficulty": "easy" if index == 0 else "moderate",
                    "split": "tuning" if index == 1 else "evaluation",
                }
            )
        records.append(
            {
                "id": f"{category}-constraint",
                "modality": "constraint",
                "text": intent,
                "reference": None,
                "relevant": sorted(by_category[category]),
                "filters": {"category": category, "maximum": "5000"},
                "judgment": "Canonical category membership intersected with active stocked offers below price cap",
                "difficulty": "hard",
                "split": "evaluation",
            }
        )
    for modality, query in (
        ("image", ""),
        ("composed", "olive upholstered wooden chair"),
        ("scene", ""),
    ):
        records.append(
            {
                "id": f"heldout-chair-{modality}",
                "modality": modality,
                "text": query,
                "reference": "marketplace-cover.jpg:chair-crop"
                if modality != "scene"
                else "marketplace-cover.jpg",
                "relevant": ["demo-chairs-01"],
                "filters": {},
                "judgment": "Human-reviewed different workspace chair; category relevance among two image-indexed products",
                "difficulty": "hard",
                "split": "evaluation",
            }
        )
    for identifier, category, query, filters in (
        (
            "chair-width",
            "chairs",
            "An upholstered reading chair",
            {"minimum_dimensions_cm": {"width_cm": "50"}, "maximum": "6000"},
        ),
        (
            "gpu-memory",
            "graphics-cards",
            "A gaming graphics card with GDDR6 memory",
            {"attributes": ["memory_type:GDDR6"], "maximum": "15000"},
        ),
        (
            "ssd-capacity",
            "storage",
            "A compact one-terabyte SSD",
            {"attributes": ["capacity_gb:1024"]},
        ),
        (
            "table-width",
            "tables",
            "A natural wood study desk",
            {
                "attributes": ["material:Oak"],
                "minimum_dimensions_cm": {"width_cm": "60"},
                "maximum": "5000",
            },
        ),
    ):
        records.append(
            {
                "id": identifier,
                "modality": "constraint",
                "text": query,
                "reference": None,
                "relevant": sorted(by_category[category]),
                "filters": {"category": category, **filters},
                "judgment": "Category membership intersected with persisted price, attribute and dimension constraints",
                "difficulty": "hard",
                "split": "evaluation",
            }
        )
    for cohort, intents in (
        ("independent_text", INDEPENDENT_INTENTS),
        ("generalization_text", GENERALIZATION_INTENTS),
        ("holdout_text", HOLDOUT_INTENTS),
    ):
        for category, intent in intents.items():
            records.append(
                {
                    "id": f"{cohort}-{category}",
                    "modality": cohort,
                    "text": intent,
                    "reference": None,
                    "relevant": sorted(by_category[category]),
                    "filters": {},
                    "judgment": "Canonical category membership for a separately authored functional paraphrase",
                    "difficulty": "hard",
                    "split": "evaluation",
                }
            )
    for view in views:
        category = view["category"]
        if CATEGORIES[category].domain != "home" or not view["synthetic"]:
            continue
        suffix = view["slug"].removeprefix(f"demo-{category}-")
        if suffix not in {"02", "05", "06"}:
            continue
        attrs = view["attributes"]
        for modality in ("render_image", "render_composed"):
            records.append(
                {
                    "id": f"{view['slug']}-{modality}",
                    "modality": modality,
                    "text": f"{attrs['colour']} {attrs['material']} {CATEGORIES[category].name.lower()}"
                    if modality == "render_composed"
                    else "",
                    "reference": f"references/{category}-{suffix}.jpg",
                    "relevant": [view["slug"]],
                    "filters": {"domain": "home"},
                    "judgment": "Exact synthetic SKU represented by an independently rasterized angle and lighting",
                    "difficulty": "hard",
                    "split": "tuning" if suffix == "02" else "evaluation",
                }
            )
    return records


def run(factory, encoder, settings, keyword_only=False):
    try:
        import psutil
    except ImportError:
        psutil = None
    with factory() as db:
        records = dataset(db)
    samples = defaultdict(list)
    raw = []
    reference = decode_image(
        (settings.catalogue_images.parent / "marketplace-cover.jpg").read_bytes()
    )
    chair = crop_image(reference, [0.32, 0.38, 0.75, 0.99])
    detector = SceneDetector(settings)
    for record in records:
        filters = SearchFilters(**record["filters"], size=10)
        query = record["text"]
        modality = record["modality"]
        if record["split"] != "evaluation":
            continue
        if keyword_only and modality not in {
            "keyword",
            "semantic",
            "constraint",
            "independent_text",
            "generalization_text",
            "holdout_text",
        }:
            continue
        with factory() as db:
            if modality in {
                "keyword",
                "semantic",
                "constraint",
                "independent_text",
                "generalization_text",
                "holdout_text",
            }:
                methods = (
                    ("keyword",)
                    if keyword_only
                    else (
                        "keyword",
                        "semantic",
                        "hybrid",
                        "rrf",
                        "adaptive",
                        "functional",
                    )
                )
                image = None
            elif modality == "scene":
                start = perf_counter()
                detections = detector.detect(reference)
                matches = [item for item in detections if item["category"] == "chairs"]
                raw.append(
                    {
                        "id": record["id"],
                        "method": "detector",
                        "detections": detections,
                        "chair_detected": bool(matches),
                        "seconds": perf_counter() - start,
                    }
                )
                if not matches:
                    continue
                image = crop_image(reference, matches[0]["box"])
                methods = ("image",)
            elif modality in {"render_image", "render_composed"}:
                image = decode_image(
                    (settings.catalogue_images / record["reference"]).read_bytes()
                )
                methods = (
                    ("original_coverage", "expanded")
                    if modality == "render_image"
                    else ("original_coverage", "expanded", "adaptive")
                )
            else:
                image = chair
                methods = (
                    ("image",)
                    if modality == "image"
                    else ("score_fusion", "embedding_fusion", "adaptive")
                )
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
            eligible_views = product_views(db, [row[0] for row in rows])
            eligible = {
                view["slug"]
                for view in eligible_views
                if all(
                    float(view["attributes"].get(key, 0)) >= float(value)
                    for key, value in filters.minimum_dimensions_cm.items()
                )
            }
            relevant = set(record["relevant"]) & eligible
            for method in methods:
                start = perf_counter()
                if method == "keyword":
                    result = browse(
                        db,
                        search=query,
                        category=filters.category,
                        domain=None,
                        page=1,
                        size=10,
                        minimum=filters.minimum,
                        maximum=filters.maximum,
                        available=True,
                        sort="relevance",
                        filters=filters.attributes,
                    )
                else:
                    result = retrieve(
                        db,
                        encoder,
                        filters,
                        query=query,
                        image=image,
                        method=method
                        if method in {"semantic", "rrf", "adaptive", "functional"}
                        else "hybrid",
                        fusion="embedding" if method == "embedding_fusion" else "score",
                        image_catalogue={"demo-chairs-01", "demo-graphics-cards-01"}
                        if method == "original_coverage"
                        else None,
                    )
                elapsed = perf_counter() - start
                answers = [item["slug"] for item in result["items"]]
                if method == "keyword" and filters.minimum_dimensions_cm:
                    answers = [answer for answer in answers if answer in eligible]
                measured = metrics(answers, relevant)
                measured["constraint_violation_rate"] = sum(
                    answer not in eligible for answer in answers
                ) / max(1, len(answers))
                measured["latency_ms"] = elapsed * 1000
                measured["coverage"] = (
                    len(answers) / min(10, len(eligible)) if eligible else 0
                )
                samples[(modality, method)].append(measured)
                raw.append(
                    {
                        "id": record["id"],
                        "method": method,
                        "answers": answers,
                        **measured,
                    }
                )
    summaries = {}
    for (group, method), values in samples.items():
        latency = sorted(item["latency_ms"] for item in values)
        summaries[f"{group}/{method}"] = {
            "queries": len(values),
            **{
                key: round(sum(row[key] for row in values) / len(values), 4)
                for key in values[0]
                if key != "latency_ms"
            },
            "p50_ms": round(median(latency), 2),
            "p95_ms": round(latency[math.ceil(0.95 * len(latency)) - 1], 2),
        }
    return {
        "identity": None if keyword_only else encoder.identity,
        "records": records,
        "summary": summaries,
        "runs": raw,
        "process_rss_mb": round(psutil.Process().memory_info().rss / 1024**2, 2)
        if psutil
        else None,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset-only", action="store_true")
    parser.add_argument("--keyword-only", action="store_true")
    args = parser.parse_args()
    settings = Settings()
    if settings.db_url is None:
        raise SystemExit("Configure PostgreSQL")
    engine = database_engine(settings.db_url)
    factory = sessionmaker(engine)
    try:
        if args.dataset_only:
            with factory() as db:
                print(json.dumps(dataset(db), indent=2))
        else:
            print(
                json.dumps(
                    run(
                        factory,
                        OpenClipEncoder(settings),
                        settings,
                        keyword_only=args.keyword_only,
                    ),
                    indent=2,
                )
            )
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
