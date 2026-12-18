"""Lexical evidence for ranking already-eligible products."""

import math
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

# Multi-facet functional taxonomy per category so natural-language queries
# describing purpose, ergonomics, or technical role generalize without
# relying on a single brittle prototype sentence.
PURPOSE_FACETS = {
    "processors": (
        "A CPU executes program instructions, arithmetic, compiling, and heavy computation.",
        "Chip that fits the motherboard socket to run simulations and desktop workloads fast.",
        "Multi-core central processor for crunching numbers, spreadsheets, and software builds.",
    ),
    "graphics-cards": (
        "A GPU renders 3D graphics, increases gaming frame rates (FPS), and accelerates video exports.",
        "Dedicated video card with GDDR memory for gaming, 3D modeling, and machine learning.",
        "PCIe graphics accelerator for smooth high-resolution gaming and rendering.",
    ),
    "motherboards": (
        "Main circuit board with CPU socket, memory slots, storage ports, and expansion slots.",
        "System board where all internal PC parts, USB headers, and PCIe cards plug in.",
        "ATX or Micro-ATX mainboard providing upgrade room and connectivity for a desktop.",
    ),
    "ram": (
        "Volatile system memory (DDR4/DDR5) holding open applications and browser tabs.",
        "Memory modules keeping multitasking, virtual machines, and active programs responsive.",
        "High-speed desktop RAM sticks for running many programs simultaneously without lag.",
    ),
    "storage": (
        "Nonvolatile SSD drive storing the operating system, games, photos, and file archives.",
        "Terabyte NVMe solid-state storage for fast boot times and large media libraries.",
        "Permanent internal drive holding installed software and growing data collections.",
    ),
    "power-supplies": (
        "Electrical PSU converting wall AC power into regulated DC watts for PC components.",
        "Reliable desktop power unit with modular cables and wattage headroom for a gaming rig.",
        "Efficiency-rated power supply delivering stable electricity to CPU and GPU.",
    ),
    "cabinets": (
        "Ventilated PC tower enclosure housing motherboard, GPU, power supply, and drives.",
        "Sturdy desktop computer case with airflow and clearance to assemble internal hardware.",
        "Protective metal chassis holding all desktop components neatly inside.",
    ),
    "cooling-systems": (
        "Thermal CPU cooler with quiet fans or liquid loop to prevent processor overheating.",
        "Heatsink and fan assembly dissipating excess heat from a silicon chip under load.",
        "Low-noise processor cooling unit keeping desktop temperatures down.",
    ),
    "monitors": (
        "High-resolution desktop screen for reading code, spreadsheets, and photo editing.",
        "IPS or VA computer display offering sharp text, wide workspace, and eye comfort.",
        "External monitor with fast refresh rate for coding, creative work, and gaming.",
    ),
    "peripherals": (
        "Input equipment—keyboard and precision mouse—for typing messages and controlling a PC.",
        "Ergonomic desktop typing and pointing devices connected via USB-C or Bluetooth.",
        "Comfortable workstation keyboard and mouse for fast writing and accurate clicking.",
    ),
    "beds": (
        "Bedroom furniture frame supporting a queen or king mattress for sleeping overnight.",
        "Sturdy wooden or upholstered bed where two people or guests can lie down and rest.",
        "Comfortable sleeping platform for a bedroom or guest room.",
    ),
    "sofas": (
        "Cushioned multi-seat living room couch for relaxing, watching movies, and family gatherings.",
        "Upholstered lounge seating accommodating two to four seated people comfortably.",
        "Soft living room sofa for lounging together with guests or family.",
    ),
    "tables": (
        "Flat horizontal wooden desk or dining surface for a laptop, paperwork, meals, or puzzles.",
        "Raised study or dining table providing sturdy workspace or eating area.",
        "Minimalist oak or ash table for working, studying, or dining.",
    ),
    "chairs": (
        "Individual seat with supportive backrest for long work sessions or dining.",
        "Comfortable ergonomic desk chair or upholstered dining chair for one person to sit.",
        "Supportive seating furniture for a desk, reading corner, or dining table.",
    ),
    "wardrobes": (
        "Tall enclosed closet cabinet with doors for hanging coats, shirts, and outfits.",
        "Bedroom storage armoire organizing clothes and garments behind closed doors.",
        "Standing wardrobe furniture keeping clothing neat and out of sight.",
    ),
    "rugs": (
        "Soft woven floor rug or carpet adding warmth and insulation to a bare floor.",
        "Patterned textile covering placed underfoot in a living room or lounge.",
        "Tufted or flatweave area rug making floors less cold and anchoring room seating.",
    ),
    "lighting": (
        "Electric lamp or fixture providing warm light for evening reading or a dim study.",
        "Indoor LED task or pendant lighting to brighten a desk, corner, or living space.",
        "Warm bedside or study lamp illuminating books and workspaces after sunset.",
    ),
    "shelves": (
        "Open tiered shelving or bookcase for arranging novels, books, and ornaments along a wall.",
        "Standing or wall-mounted shelves organizing books and decorative objects in rows.",
        "Multi-tier storage rack for displaying a collection of books and keepsakes.",
    ),
    "decorative-accessories": (
        "Small ornamental home accent—vase or tray—to finish the look of a nightstand or table.",
        "Decorative ceramic, glass, or wooden object embellishing a shelf, desk, or bedside.",
        "Compact interior styling piece adding visual character to a room.",
    ),
}

PURPOSES = {category: facets[0] for category, facets in PURPOSE_FACETS.items()}


@lru_cache(maxsize=4)
def purpose_vectors(encoder, identity):
    flat_categories = []
    flat_texts = []
    for category, facets in PURPOSE_FACETS.items():
        for facet in facets:
            flat_categories.append(category)
            flat_texts.append(facet)
    vectors = encoder.text(flat_texts)
    grouped = {category: [] for category in PURPOSE_FACETS}
    for category, vec in zip(flat_categories, vectors, strict=True):
        grouped[category].append(vec)
    return grouped


def functional_probabilities(
    encoder, identity, vector, categories, *, temperature=0.025
) -> dict[str, float]:
    """Return calibrated softmax probabilities over eligible categories."""
    grouped = purpose_vectors(encoder, identity)
    raw_scores = {}
    for category, prototypes in grouped.items():
        if category not in categories:
            continue
        sims = [
            sum(a * b for a, b in zip(vector, proto, strict=True))
            for proto in prototypes
        ]
        # Blend strongest facet match with mean facet alignment.
        raw_scores[category] = 0.65 * max(sims) + 0.35 * (sum(sims) / len(sims))
    if not raw_scores:
        return {}
    peak = max(raw_scores.values())
    exps = {
        cat: math.exp((score - peak) / temperature) for cat, score in raw_scores.items()
    }
    total = sum(exps.values())
    return {cat: val / total for cat, val in exps.items()} if total > 0 else {}


def functional_intent(encoder, identity, vector, categories):
    probs = functional_probabilities(encoder, identity, vector, categories)
    if not probs:
        return None
    top_category, top_prob = max(probs.items(), key=lambda item: item[1])
    if len(probs) > 1 and top_prob < 0.12:
        return None
    return top_category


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
