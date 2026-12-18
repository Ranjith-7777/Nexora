from hashlib import sha256

CATEGORY_CONTEXT = {
    "processors": "Central processing unit (CPU) for computation, compiling code, multitasking, simulations, and desktop workloads.",
    "graphics-cards": "Dedicated GPU for 3D rendering, gaming frame rates, video export acceleration, and parallel compute.",
    "motherboards": "Main system circuit board connecting CPU socket, RAM slots, storage ports, USB headers, and expansion cards.",
    "ram": "System memory modules keeping active applications, browser tabs, and virtual machines responsive.",
    "storage": "Nonvolatile solid-state drive (SSD) for operating system boot, applications, games, and file archives.",
    "power-supplies": "Regulated PSU converting AC wall electricity into stable DC power for desktop PC components.",
    "cabinets": "Ventilated desktop PC tower chassis housing motherboard, GPU, cooling, and internal hardware.",
    "cooling-systems": "Thermal CPU cooler with fans or liquid loop dissipating processor heat quietly under load.",
    "monitors": "Desktop display screen for sharp code reading, spreadsheets, photo editing, and high-refresh visuals.",
    "peripherals": "Desktop input peripheral (keyboard or precision mouse) for typing, pointer control, and productivity.",
    "beds": "Bedroom sleeping furniture frame supporting a mattress for comfortable overnight rest.",
    "sofas": "Cushioned living room lounge seating accommodating multiple seated people for relaxing and gatherings.",
    "tables": "Horizontal desk or dining table surface for laptops, paperwork, study, meals, and workspace tasks.",
    "chairs": "Ergonomic or dining seat with back support for comfortable sitting during work or meals.",
    "wardrobes": "Tall enclosed closet cabinet with doors for hanging coats, outfits, and organizing garments.",
    "rugs": "Woven textile floor covering adding warmth, cushioning, and pattern under feet in a room.",
    "lighting": "Indoor electric lamp or fixture providing warm illumination for reading corners and study areas.",
    "shelves": "Tiered wall or standing bookcase shelving for organizing and displaying books and objects.",
    "decorative-accessories": "Small ornamental home accent such as a vase or tray for tables, shelves, or nightstands.",
}


def product_text(view: dict) -> str:
    category = view["category"]
    category_label = category.replace("-", " ")
    context = CATEGORY_CONTEXT.get(category, "")
    attributes = ", ".join(
        f"{key.replace('_', ' ')} {value}"
        for key, value in sorted(view["attributes"].items())
        if not key.startswith("requires_") and key != "required_connectors"
    )
    description = view.get("description", "").strip()
    if description.lower().startswith("synthetic nexora demonstration product"):
        description = ""
    parts = [
        f"{view['name']} ({category_label}).",
        context,
        description,
        attributes,
    ]
    return " ".join(part for part in parts if part).strip()


def text_hash(text: str) -> str:
    return sha256(text.encode("utf-8")).hexdigest()
