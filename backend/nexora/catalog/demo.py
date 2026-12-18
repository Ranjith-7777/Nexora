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
from nexora.catalog.service import category_id
from nexora.catalog.specifications import CATEGORIES, validate_attributes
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

REFERENCE_PC_SPECIFICATIONS = {
    "processors": {"required_connectors": "eps8:1"},
    "graphics-cards": {"required_connectors": "pcie8:2"},
    "motherboards": {
        "supported_cpu_models": "NXD-PROCESSORS-02",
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


def demo_attributes(category: str, index: int) -> dict[str, str]:
    attributes = {}
    for key, kind in CATEGORIES[category].fields.items():
        choices = CATEGORY_OVERRIDES.get(category, {}).get(key)
        if choices is None:
            choices = (TEXT_VALUES if kind == "text" else NUMBERS)[key]
        attributes[key] = str(choices[index % len(choices)])
    return validate_attributes(category, attributes)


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
                    name=f"{line} {spec.name} {index:02d}",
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
                REFERENCE_PC_SPECIFICATIONS.get(category, {}) if index == 2 else {}
            )
            if category == "processors" and index == 1:
                specifications = {"required_connectors": "eps8:1"}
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
            media = DEMO_IMAGES.get(slug)
            if slug in RENDERS:
                attrs = demo_attributes(category, index)
                media = (
                    f"/demo/{RENDERS[slug]}",
                    f"Synthetic illustration of {line} {spec.name.lower()}, {attrs['colour'].lower()}, {attrs['material'].lower()}",
                )
            if media:
                url, alt_text = media
                db.execute(
                    insert(ProductImage)
                    .values(
                        product_id=product.id, url=url, alt_text=alt_text, position=0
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
                price = Decimal(
                    749
                    + (group % 6) * 1800
                    + index * (389 if spec.domain == "pc" else 569)
                    + offset * 715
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
                    db.add(
                        Inventory(
                            listing_id=listing_id, on_hand=(index + offset + group) % 14
                        )
                    )
            counts[spec.domain] += 1
    return counts
