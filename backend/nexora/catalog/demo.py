from datetime import UTC, datetime
from decimal import Decimal
from secrets import token_urlsafe

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from nexora.catalog.demo_media import RENDERS
from nexora.catalog.models import (
    Inventory,
    Product,
    ProductAttribute,
    ProductImage,
    ProductVariant,
    SellerListing,
)
from nexora.catalog.service import category_id, record_price
from nexora.catalog.specifications import CATEGORIES, validate_attributes
from nexora.commerce.models import SellerPolicy
from nexora.identity.models import SellerProfile, User
from nexora.identity.security import hash_password
from nexora.intelligence.text import CATEGORY_CONTEXT

LINES = (
    "Aster",
    "Banyan",
    "Cedar",
    "Dune",
    "Elm",
    "Fjord",
    "Grove",
    "Haven",
    "Iris",
    "Juniper",
    "Kite",
    "Lumen",
)
SELLERS = (
    "Demo · Circuit House",
    "Demo · Workbench Supply",
    "Demo · Form Studio",
    "Demo · Grain and Loom",
    "Demo · Common Ground",
)
DEMO_IMAGES = {
    "demo-chairs-01": (
        "/demo/chair.jpg",
        "Illustrative demo photo of an olive upholstered ash dining chair",
    ),
    "demo-graphics-cards-01": (
        "/demo/gpu.jpg",
        "Illustrative demo photo of a graphite dual-fan graphics card",
    ),
}
TEXT_VALUES = {
    "socket": ("AM5", "LGA1700"),
    "interface": ("PCIe 4.0", "PCIe 5.0"),
    "memory_type": ("DDR5", "DDR4"),
    "chipset": ("B650", "X670"),
    "form_factor": ("ATX", "Micro-ATX"),
    "efficiency_rating": ("Gold", "Platinum"),
    "cooling_type": ("Air", "Liquid"),
    "panel": ("IPS", "VA"),
    "resolution": ("2560x1440", "3840x2160"),
    "device_type": ("Keyboard", "Mouse"),
    "colour": ("Sand", "Olive", "Charcoal", "Natural"),
    "material": ("Oak", "Ash", "Powder-coated steel"),
    "style": ("Contemporary", "Minimal", "Mid-century"),
    "texture": ("Smooth", "Woven", "Matte"),
    "bed_size": ("Queen", "King"),
    "shape": ("Round", "Rectangular"),
    "weave": ("Flatweave", "Tufted"),
    "bulb_type": ("LED", "E27"),
    "object_type": ("Vase", "Tray"),
}
NUMBERS = {
    "cores": (6, 8, 12, 16),
    "boost_ghz": ("4.9", "5.2", "5.4"),
    "power_w": (65, 105, 125),
    "memory_gb": (8, 12, 16, 24),
    "length_mm": (240, 285, 325),
    "memory_slots": (2, 4),
    "capacity_gb": (16, 32, 64),
    "speed_mt_s": (4800, 5600, 6000),
    "read_mb_s": (3500, 5000, 7000),
    "width_mm": (200, 215, 240),
    "height_mm": (150, 160, 175),
    "depth_mm": (360, 430, 480),
    "gpu_clearance_mm": (320, 360, 400),
    "diagonal_in": (24, 27, 32),
    "refresh_hz": (75, 144, 165),
    "weight_g": (75, 90, 110),
    "width_cm": (45, 60, 85),
    "height_cm": (48, 72, 90),
    "depth_cm": (35, 45, 55),
    "weight_kg": (7, 12, 18),
    "seats": (2, 3, 4),
    "seat_height_cm": (42, 46),
    "doors": (2, 3, 4),
    "pile_height_mm": (4, 8, 12),
    "lumens": (400, 600, 900),
    "load_capacity_kg": (15, 25, 35),
}
CATEGORY_OVERRIDES = {
    "graphics-cards": {"memory_type": ("GDDR6", "GDDR6X"), "power_w": (165, 220, 290)},
    "storage": {
        "interface": ("NVMe PCIe 4.0", "NVMe PCIe 5.0"),
        "form_factor": ("M.2 2280",),
        "capacity_gb": (512, 1024, 2048, 4096),
    },
    "motherboards": {"socket": ("AM5",), "memory_type": ("DDR5",)},
    "power-supplies": {"length_mm": (140, 160, 180), "power_w": (550, 650, 750, 850)},
    "peripherals": {"interface": ("USB-C", "Bluetooth")},
    "ram": {"form_factor": ("DIMM", "SO-DIMM")},
    "cabinets": {"height_mm": (410, 450, 510)},
    "beds": {
        "width_cm": (160, 180, 200),
        "depth_cm": (200, 210),
        "weight_kg": (38, 48, 58),
    },
    "sofas": {
        "width_cm": (165, 195, 230),
        "depth_cm": (85, 95, 105),
        "weight_kg": (40, 55, 75),
        "material": ("Linen", "Velvet", "Leather"),
    },
    "chairs": {"width_cm": (45, 50, 55)},
    "wardrobes": {
        "width_cm": (90, 120, 160),
        "height_cm": (185, 195, 210),
        "weight_kg": (52, 65, 82),
    },
    "rugs": {
        "width_cm": (120, 160, 200),
        "depth_cm": (180, 230, 290),
        "height_cm": ("0.4", "0.8", "1.2"),
        "material": ("Wool", "Jute", "Cotton"),
    },
    "lighting": {
        # Number 2 is the red enamel pendant that hangs over the home page.
        "colour": ("Sand", "Olive", "Red", "Charcoal"),
        "power_w": (6, 8, 11),
        "width_cm": (22, 30, 42),
        "weight_kg": ("1.2", "2.5", 4),
    },
    "decorative-accessories": {
        "width_cm": (12, 18, 24),
        "height_cm": (14, 22, 30),
        "weight_kg": ("0.4", "0.8", "1.2"),
        "material": ("Stoneware", "Glass", "Marble"),
    },
}

# Even-numbered PC parts publish the optional fields that the fit checks need.
# Odd-numbered parts leave them out, so the catalogue also shows what an honest
# "not enough information" answer looks like.
AM5_PROCESSORS = ", ".join(f"NXD-PROCESSORS-{index:02d}" for index in range(2, 11, 2))
PUBLISHED_PC_SPECIFICATIONS = {
    "processors": {"required_connectors": "eps8:1"},
    "graphics-cards": {"required_connectors": "pcie8:2"},
    "motherboards": {
        "supported_cpu_models": AM5_PROCESSORS,
        "max_memory_gb": "128",
        "storage_ports": "nvme pcie 4.0:2, sata:2",
        "power_w": "42",
        "required_connectors": "atx24:1",
    },
    "ram": {"modules": "2", "power_w": "9"},
    "storage": {"power_w": "7", "required_connectors": "none:0"},
    "power-supplies": {"available_connectors": "atx24:1, eps8:1, pcie8:2"},
    "cabinets": {
        "supported_form_factors": "ATX, Micro-ATX",
        "cooler_clearance_mm": "180",
    },
    "cooling-systems": {"required_connectors": "none:0"},
}

# The specification that sets the price, then the price for each value (₹).
PRICED_BY = {
    "processors": ("cores", {"6": 9490, "8": 13990, "12": 22490, "16": 31990}),
    "graphics-cards": (
        "memory_gb",
        {"8": 17990, "12": 26990, "16": 38990, "24": 72990},
    ),
    "ram": ("capacity_gb", {"16": 3490, "32": 6290, "64": 11990}),
    "storage": (
        "capacity_gb",
        {"512": 3190, "1024": 5490, "2048": 9990, "4096": 21490},
    ),
    "power-supplies": (
        "power_w",
        {"550": 3790, "650": 4990, "750": 6990, "850": 8990},
    ),
    "monitors": ("diagonal_in", {"24": 9490, "27": 15990, "32": 24490}),
    "beds": ("width_cm", {"160": 17990, "180": 22990, "200": 27990}),
    "sofas": ("seats", {"2": 18990, "3": 26990, "4": 36990}),
    "wardrobes": ("doors", {"2": 13990, "3": 18990, "4": 25990}),
    "rugs": ("width_cm", {"120": 2490, "160": 4290, "200": 6990}),
}
BASE_PRICE = {
    "motherboards": 7990,
    "cabinets": 3290,
    "cooling-systems": 1690,
    "peripherals": 990,
    "tables": 4990,
    "chairs": 3290,
    "lighting": 890,
    "shelves": 2490,
    "decorative-accessories": 490,
}

# Terms the fictional sellers publish. The last one leaves most of them out.
SELLER_TERMS = (
    (10, "149.00", 2, None, "1 year from the seller on manufacturing faults."),
    (7, "199.00", 2, None, "3 years from the seller on manufacturing faults."),
    (14, None, None, None, "2 years on frames and joints."),
    (14, "299.00", 3, ["1", "2", "4", "5", "6"], "1 year on weaving and stitching."),
    (None, None, None, None, None),
)


def demo_name(category: str, line: str, attributes: dict[str, str]) -> str:
    def value(key: str) -> str:
        return attributes[key]

    capacity = int(attributes.get("capacity_gb", 0))
    size = f"{capacity // 1024} TB" if capacity >= 1024 else f"{capacity} GB"
    noun = {
        "processors": lambda: f"{value('cores')}-core processor",
        "graphics-cards": lambda: f"{value('memory_gb')} GB graphics card",
        "motherboards": lambda: f"{value('form_factor')} motherboard",
        "ram": lambda: f"{size} {value('memory_type')} memory",
        "storage": lambda: f"{size} NVMe drive",
        "power-supplies": lambda: f"{value('power_w')} W power supply",
        "cabinets": lambda: f"{value('form_factor')} case",
        "cooling-systems": lambda: f"{value('cooling_type').lower()} CPU cooler",
        "monitors": lambda: f"{value('diagonal_in')}-inch monitor",
        "peripherals": lambda: value("device_type").lower(),
        "beds": lambda: f"{value('bed_size').lower()} bed",
        "sofas": lambda: f"{value('seats')}-seat sofa",
        "tables": lambda: f"{value('shape').lower()} table",
        "chairs": lambda: f"{value('colour').lower()} chair",
        "wardrobes": lambda: f"{value('doors')}-door wardrobe",
        "rugs": lambda: f"{value('material').lower()} rug",
        "lighting": lambda: f"{value('colour').lower()} lamp",
        "shelves": lambda: f"{value('colour').lower()} shelves",
        "decorative-accessories": lambda: (
            f"{value('material').lower()} {value('object_type').lower()}"
        ),
    }[category]
    return f"{line} {noun()}"


def demo_price(category: str, index: int, offset: int, attributes) -> Decimal:
    if category in PRICED_BY:
        key, prices = PRICED_BY[category]
        price = prices[attributes[key]] + index * 40
    else:
        price = BASE_PRICE[category] + index * max(60, BASE_PRICE[category] // 25) * 2
    # A second seller charges about four percent more.
    price += offset * max(30, price // 25)
    return Decimal(price // 10 * 10 + 9)


def demo_attributes(category: str, index: int) -> dict[str, str]:
    attributes = {}
    for key, kind in CATEGORIES[category].fields.items():
        choices = CATEGORY_OVERRIDES.get(category, {}).get(key)
        if choices is None:
            choices = (TEXT_VALUES if kind == "text" else NUMBERS)[key]
        attributes[key] = str(choices[index % len(choices)])
    return validate_attributes(category, attributes)


def demo_products() -> list[dict]:
    """What the picture studio needs: `frontend/tools/render-demo.mjs`."""
    return [
        {
            "slug": f"demo-{category}-{index:02}",
            "category": category,
            "attributes": demo_attributes(category, index),
        }
        for category, spec in CATEGORIES.items()
        for index in range(1, 13 if spec.domain == "home" else 11)
    ]


def seed_demo(db: Session) -> dict[str, int]:
    sellers = []
    for index, name in enumerate(SELLERS, 1):
        email = f"nexora-demo-seller-{index}@seed.invalid"
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            user = User(
                email=email,
                display_name=name,
                role_name="SELLER",
                password_hash=hash_password(token_urlsafe(32)),
            )
            db.add(user)
            db.flush()
            db.add(
                SellerProfile(
                    user_id=user.id,
                    business_name=name,
                    description="Synthetic development vendor.",
                    status="approved",
                    synthetic=True,
                    approved_at=datetime.now(UTC),
                )
            )
            db.flush()
        seller = db.scalar(
            select(SellerProfile).where(
                SellerProfile.user_id == user.id, SellerProfile.synthetic
            )
        )
        if seller is None:
            raise RuntimeError("A demo vendor identifier belongs to a non-demo account")
        days, fee, express, pins, warranty = SELLER_TERMS[index - 1]
        db.execute(
            insert(SellerPolicy)
            .values(
                seller_id=seller.id,
                return_days=days,
                express_fee=fee,
                express_days=express,
                pin_prefixes=pins,
                warranty=warranty,
            )
            .on_conflict_do_nothing(index_elements=[SellerPolicy.seller_id])
        )
        sellers.append(seller.id)

    counts = {"pc": 0, "home": 0, "sellers": len(sellers)}
    for group, (category, spec) in enumerate(CATEGORIES.items()):
        group_id = category_id(db, category)
        for index, line in enumerate(LINES[: 10 if spec.domain == "pc" else 12], 1):
            sku = f"NXD-{category.upper()}-{index:02d}"
            slug = f"demo-{category}-{index:02d}"
            product = db.scalar(select(Product).where(Product.slug == slug))
            if product is None:
                product = Product(
                    category_id=group_id,
                    owner_id=sellers[group % len(sellers)],
                    slug=slug,
                    name=demo_name(category, line, demo_attributes(category, index)),
                    status="approved",
                    synthetic=True,
                    manufacturer="Nexora Demo (fictional)",
                    model_name=sku,
                    description=CATEGORY_CONTEXT.get(
                        category,
                        f"Demonstration product for the {spec.name.lower()} catalogue.",
                    ),
                )
                db.add(product)
                db.flush()
                db.add_all(
                    ProductAttribute(product_id=product.id, name=key, value=value)
                    for key, value in demo_attributes(category, index).items()
                )
                db.add(ProductVariant(product_id=product.id, sku=sku, name="Standard"))
                db.flush()
            if not product.synthetic:
                raise RuntimeError("A demo SKU belongs to a non-demo product")
            specifications = (
                {} if index % 2 else PUBLISHED_PC_SPECIFICATIONS.get(category, {})
            )
            if specifications:
                for key, value in specifications.items():
                    db.execute(
                        insert(ProductAttribute)
                        .values(product_id=product.id, name=key, value=value)
                        .on_conflict_do_nothing(
                            index_elements=[
                                ProductAttribute.product_id,
                                ProductAttribute.name,
                            ]
                        )
                    )
            name = demo_name(category, line, demo_attributes(category, index))
            media = [(f"/demo/{RENDERS[slug]}", f"Illustration of {name}")]
            if slug in DEMO_IMAGES:
                media.insert(0, DEMO_IMAGES[slug])
            for position, (url, alt_text) in enumerate(media):
                db.execute(
                    insert(ProductImage)
                    .values(
                        product_id=product.id,
                        url=url,
                        alt_text=alt_text,
                        position=position,
                    )
                    .on_conflict_do_nothing(
                        index_elements=[ProductImage.product_id, ProductImage.position]
                    )
                )
            variant = db.scalar(
                select(ProductVariant).where(
                    ProductVariant.sku == sku, ProductVariant.product_id == product.id
                )
            )
            for offset in range(2 if index % 2 else 1):
                seller = sellers[(group + index + offset) % len(sellers)]
                price = demo_price(
                    category, index, offset, demo_attributes(category, index)
                )
                listing_id = db.scalar(
                    insert(SellerListing)
                    .values(
                        seller_id=seller,
                        variant_id=variant.id,
                        unit_price=price,
                        currency="INR",
                        active=True,
                        delivery_days=2 + (index + offset + group) % 12,
                    )
                    .on_conflict_do_nothing(
                        index_elements=[
                            SellerListing.seller_id,
                            SellerListing.variant_id,
                        ]
                    )
                    .returning(SellerListing.id)
                )
                if listing_id is not None:
                    record_price(db, listing_id, price)
                    db.add(
                        Inventory(
                            listing_id=listing_id, on_hand=(index + offset + group) % 14
                        )
                    )
            counts[spec.domain] += 1
    return counts
