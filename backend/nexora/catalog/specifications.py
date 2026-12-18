from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from fastapi import HTTPException


@dataclass(frozen=True)
class CategorySpec:
    name: str
    domain: str
    fields: dict[str, str]


def spec(name: str, domain: str, text: str, numbers: str) -> CategorySpec:
    return CategorySpec(
        name,
        domain,
        dict.fromkeys(text.split(), "text") | dict.fromkeys(numbers.split(), "number"),
    )


def pc(name: str, text: str, numbers: str) -> CategorySpec:
    return spec(name, "pc", text, numbers)


def home(name: str, text: str = "", numbers: str = "") -> CategorySpec:
    return spec(
        name,
        "home",
        f"colour material style texture {text}",
        f"width_cm height_cm depth_cm weight_kg {numbers}",
    )


CATEGORIES = {
    "processors": pc("Processors", "socket", "cores boost_ghz power_w"),
    "graphics-cards": pc(
        "Graphics cards", "interface memory_type", "memory_gb length_mm power_w"
    ),
    "motherboards": pc(
        "Motherboards", "socket chipset memory_type form_factor", "memory_slots"
    ),
    "ram": pc("RAM", "memory_type form_factor", "capacity_gb speed_mt_s"),
    "storage": pc("Storage", "interface form_factor", "capacity_gb read_mb_s"),
    "power-supplies": pc(
        "Power supplies", "form_factor efficiency_rating", "power_w length_mm"
    ),
    "cabinets": pc(
        "Cabinets", "form_factor", "width_mm height_mm depth_mm gpu_clearance_mm"
    ),
    "cooling-systems": pc(
        "Cooling systems", "socket cooling_type", "height_mm power_w"
    ),
    "monitors": pc("Monitors", "panel resolution", "diagonal_in refresh_hz power_w"),
    "peripherals": pc("Peripherals", "device_type interface", "weight_g"),
    "beds": home("Beds", "bed_size"),
    "sofas": home("Sofas", "", "seats"),
    "tables": home("Tables", "shape"),
    "chairs": home("Chairs", "", "seat_height_cm"),
    "wardrobes": home("Wardrobes", "", "doors"),
    "rugs": home("Rugs", "weave", "pile_height_mm"),
    "lighting": home("Lighting", "bulb_type", "power_w lumens"),
    "shelves": home("Shelves", "", "load_capacity_kg"),
    "decorative-accessories": home("Decorative accessories", "object_type"),
}

# Optional specifications support compatibility without inventing values for
# existing catalogue records or requiring them for conventional marketplace use.
OPTIONAL_COMPATIBILITY_FIELDS = {
    "processors": {"required_connectors": "text"},
    "graphics-cards": {"required_connectors": "text"},
    "motherboards": {
        "supported_cpu_models": "list",
        "max_memory_gb": "number",
        "storage_ports": "text",
        "power_w": "number",
        "required_connectors": "text",
    },
    "ram": {"modules": "number", "power_w": "number"},
    "storage": {"power_w": "number", "required_connectors": "text"},
    "power-supplies": {"available_connectors": "text"},
    "cabinets": {"supported_form_factors": "text", "cooler_clearance_mm": "number"},
    "cooling-systems": {"required_connectors": "text"},
}


def category_spec(slug: str) -> CategorySpec:
    category = CATEGORIES.get(slug)
    if category is None:
        raise HTTPException(422, "Unknown marketplace category")
    return category


def optional_fields(slug, category):
    if category.domain == "home":
        return {"requires_categories": "text"}
    return OPTIONAL_COMPATIBILITY_FIELDS.get(slug, {})


def normalize(kind: str, value: str) -> str:
    value = value.strip()
    if kind == "text" and 0 < len(value) <= 100:
        return value
    if kind == "list" and 0 < len(value) <= 500:
        return value
    if kind == "number":
        try:
            number = Decimal(value)
            if (
                number.is_finite()
                and 0 < number <= 1_000_000
                and number.as_tuple().exponent >= -3
            ):
                return format(number.normalize(), "f")
        except InvalidOperation:
            pass
    raise HTTPException(422, "Invalid category attribute value")


def validate_attributes(slug: str, attributes: dict[str, str]) -> dict[str, str]:
    category = category_spec(slug)
    fields = category.fields | optional_fields(slug, category)
    if not category.fields.keys() <= attributes.keys() <= fields.keys():
        raise HTTPException(
            422,
            "Provide the required category attributes and only recognized optional fields",
        )
    return {name: normalize(fields[name], value) for name, value in attributes.items()}
