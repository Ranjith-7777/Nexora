from dataclasses import replace
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy.orm import Session

from nexora.catalog.demo import seed_demo
from nexora.compatibility.demo import seed_links
from nexora.compatibility.evidence import Component
from nexora.compatibility.schemas import RoomConstraints
from nexora.compatibility.service import evaluate
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market

API = "/api/v1/compatibility"
PC = {
    "processors": {
        "model_name": "CPU-1",
        "socket": "AM5",
        "power_w": "90",
        "required_connectors": "eps8:1",
    },
    "motherboards": {
        "socket": "AM5",
        "chipset": "B650",
        "supported_cpu_models": "CPU-1, CPU-2",
        "memory_type": "DDR5",
        "memory_slots": "2",
        "max_memory_gb": "64",
        "form_factor": "mATX",
        "storage_ports": "nvme:1,sata:2",
        "power_w": "48",
        "required_connectors": "atx24:1",
    },
    "ram": {"memory_type": "DDR5", "modules": "2", "capacity_gb": "32", "power_w": "8"},
    "cabinets": {
        "supported_form_factors": "mATX, Mini-ITX",
        "gpu_clearance_mm": "320",
        "cooler_clearance_mm": "165",
    },
    "graphics-cards": {
        "length_mm": "290",
        "power_w": "230",
        "required_connectors": "pcie8:2",
    },
    "storage": {"interface": "NVMe", "power_w": "5", "required_connectors": "none:0"},
    "power-supplies": {
        "power_w": "650",
        "available_connectors": "atx24:1,eps8:1,pcie8:2",
    },
    "cooling-systems": {
        "socket": "AM4, AM5",
        "height_mm": "157",
        "power_w": "3",
        "required_connectors": "none:0",
    },
}


def component(category, attributes, placement=None):
    return Component(uuid4(), category, category, attributes, placement=placement or {})


def report(items, requirements=None):
    return evaluate(
        "home" if requirements else "pc", items, requirements or RoomConstraints(), []
    )


def test_valid_pc_and_aggregate_storage():
    items = [component(category, attrs) for category, attrs in PC.items()]
    assert report(items)["status"] == "compatible"
    assert set(report(items)["reusable_items"]) == {item.id for item in items}
    result = report([*items, component("storage", PC["storage"])])
    assert [finding.rule for finding in result["violations"]] == [
        "pc.storage_interfaces"
    ]


@pytest.mark.parametrize(
    ("category", "key", "value", "rule", "status"),
    [
        ("processors", "socket", "LGA1700", "pc.cpu_socket", "incompatible"),
        ("processors", "model_name", "CPU-9", "pc.chipset_cpu", "incompatible"),
        ("ram", "memory_type", "DDR4", "pc.ram_type", "incompatible"),
        ("ram", "modules", "4", "pc.ram_slots", "incompatible"),
        ("ram", "capacity_gb", "96", "pc.ram_capacity", "incompatible"),
        ("cabinets", "supported_form_factors", "ATX", "pc.board_case", "incompatible"),
        ("power-supplies", "power_w", "400", "pc.psu_capacity", "incompatible"),
        (
            "power-supplies",
            "available_connectors",
            "atx24:1,eps8:1,pcie8:1",
            "pc.psu_connectors",
            "incompatible",
        ),
        ("graphics-cards", "length_mm", "321", "pc.gpu_clearance", "incompatible"),
        ("cooling-systems", "socket", "LGA1700", "pc.cooler_mount", "incompatible"),
        ("cooling-systems", "height_mm", "175", "pc.cooler_height", "incompatible"),
        ("cabinets", "cooler_clearance_mm", None, "pc.cooler_height", "unknown"),
        ("motherboards", "supported_cpu_models", None, "pc.chipset_cpu", "unknown"),
        ("storage", "interface", None, "pc.storage_interfaces", "unknown"),
    ],
)
def test_pc_rules_and_missing_specs(category, key, value, rule, status):
    specs = PC[category].copy()
    if value is None:
        specs.pop(key)
    else:
        specs[key] = value
    result = report(
        [
            component(kind, specs if kind == category else attrs)
            for kind, attrs in PC.items()
        ]
    )
    assert result["status"] == status
    finding = next(entry for entry in result["findings"] if entry.rule == rule)
    assert finding.status == status and finding.attributes and finding.explanation
    if value is None:
        assert f"{category}: {key}" in finding.missing


def test_room_bounds_overlap_dependencies_and_preferences():
    chair = component(
        "chairs",
        {
            "width_cm": "60",
            "depth_cm": "40",
            "height_cm": "70",
            "requires_categories": "tables",
            "colour": "olive",
        },
        {"x_cm": 0, "y_cm": 0, "clearance_width_cm": 15},
    )
    table = component(
        "tables",
        {"width_cm": "85", "depth_cm": "45", "height_cm": "75"},
        {"x_cm": 78, "y_cm": 0, "rotate": True},
    )
    room = RoomConstraints(
        width_cm=140,
        depth_cm=140,
        height_cm=240,
        prefer={"chairs": {"colour": "white"}},
    )
    result = report([chair, table], room)
    assert result["status"] == "compatible" and not result["preferences"][0]["matches"]
    assert report([chair], room)["violations"][0].rule == "room.depends.tables"
    assert (
        report([chair, replace(table, placement={"x_cm": 60, "y_cm": 0})], room)[
            "status"
        ]
        == "incompatible"
    )
    assert (
        report([chair, table], room.model_copy(update={"width_cm": 100}))["violations"][
            0
        ].rule
        == "room.bounds"
    )
    assert (
        report(
            [chair, table],
            room.model_copy(update={"must_match": {"chairs": {"colour": "white"}}}),
        )["status"]
        == "incompatible"
    )
    assert report([chair, replace(table, placement={})], room)["status"] == "unknown"


async def own(client, **data):
    response = await client.post(f"{API}/owned", json=data)
    assert response.status_code == 201, response.text
    return response.json()


@pytest.mark.anyio
async def test_private_ownership_configuration_photo_and_authorization(market):
    buyer, other, seller = market["buyer1"], market["buyer2"], market["seller1"]
    row = await own(
        buyer,
        name="My inherited chair",
        category="chairs",
        attributes={"width_cm": "40"},
    )
    item_id = row["id"]
    response = await buyer.post(
        f"{API}/configurations",
        json={
            "name": "Studio",
            "domain": "home",
            "items": [{"owned_product_id": item_id}],
        },
    )
    assert response.status_code == 201, response.text
    config_id = response.json()["id"]
    assert (await other.get(f"{API}/owned")).json() == []
    assert (await other.get(f"{API}/configurations")).json() == []
    assert (
        await other.get(f"{API}/configurations/{config_id}/report")
    ).status_code == 404
    assert (
        await other.post(
            f"{API}/configurations/{config_id}/impact",
            json={"owned_product_id": item_id},
        )
    ).status_code == 404
    assert (await other.delete(f"{API}/owned/{item_id}")).status_code == 404
    assert (await seller.get(f"{API}/owned")).status_code == 403
    assert (
        await other.post(
            f"{API}/configurations",
            json={
                "name": "Studio",
                "domain": "home",
                "items": [{"owned_product_id": item_id}],
            },
        )
    ).status_code == 404
    photo = Path("frontend/public/demo/chair.jpg").read_bytes()
    uploaded = await buyer.put(
        f"{API}/owned/{item_id}/photo",
        files={"image": ("../../owned.jpg", photo, "image/jpeg")},
    )
    assert uploaded.status_code == 200
    url = uploaded.json()["photo_url"]
    assert (await buyer.get(url)).headers["cache-control"] == "private, no-store"
    assert (await other.get(url)).status_code == 404
    assert (
        await buyer.put(
            f"{API}/owned/{item_id}",
            json={
                "name": "Restored chair",
                "category": "chairs",
                "attributes": {"width_cm": "42"},
            },
        )
    ).json()["name"] == "Restored chair"
    assert (await buyer.delete(f"{API}/owned/{item_id}")).status_code == 204
    assert (await buyer.get(f"{API}/configurations")).json()[0]["items"] == []


@pytest.mark.anyio
async def test_demo_links_repeat_safely_and_say_only_what_products_publish(
    market, test_engine
):
    with Session(test_engine) as db, db.begin():
        seed_demo(db)
        assert seed_links(db) == seed_links(db) > 40
    catalogue = "/api/v1/catalog/products/demo-"
    buyer = market["buyer1"]
    table = (await buyer.get(f"{catalogue}tables-01")).json()
    graph = (await buyer.get(f"{API}/products/{table['id']}/graph")).json()
    links = [edge for edge in graph["edges"] if edge["source_id"] == table["id"]]
    assert links
    slugs = {node["id"]: node["slug"] for node in graph["nodes"]}
    for edge in links:
        assert edge["kind"] == "complements"
        other = (
            await buyer.get(f"/api/v1/catalog/products/{slugs[edge['target_id']]}")
        ).json()
        shared = {
            value.lower()
            for key, value in table["attributes"].items()
            if key in {"style", "material", "colour"}
            and other["attributes"][key] == value
        }
        assert shared
        assert all(f"({value})" in edge["explanation"] for value in shared)


@pytest.mark.anyio
async def test_curated_graph_impact_candidates_and_harmony(market, test_engine):
    with Session(test_engine) as db, db.begin():
        seed_demo(db)
    buyer, admin = market["buyer1"], market["admin"]
    chair, table, rug, lamp = [
        (await buyer.get(f"/api/v1/catalog/products/demo-{category}-01")).json()
        for category in ("chairs", "tables", "rugs", "lighting")
    ]
    for source, target, kind in (
        (chair, table, "depends_on"),
        (table, rug, "requires_accessory"),
        (chair, table, "complements"),
        (chair, lamp, "incompatible_with"),
    ):
        payload = {
            "kind": kind,
            "source_id": source["id"],
            "target_id": target["id"],
            "explanation": f"Curated evidence for {kind}",
        }
        assert (
            await buyer.put(f"{API}/relationships", json=payload)
        ).status_code == 403
        response = await admin.put(f"{API}/relationships", json=payload)
        assert response.status_code == 200, response.text
    traversal = (await buyer.get(f"{API}/products/{chair['id']}/graph?depth=2")).json()
    assert {item["id"] for item in traversal["nodes"]} == {
        item["id"] for item in (chair, table, rug, lamp)
    }
    assert len(traversal["edges"]) == 4
    linked = [await own(buyer, product_id=item["id"]) for item in (chair, table, rug)]
    response = await buyer.post(
        f"{API}/configurations",
        json={
            "name": "Reading room",
            "domain": "home",
            "requirements": {"width_cm": 1500, "height_cm": 500, "depth_cm": 1500},
            "items": [
                {
                    "owned_product_id": item["id"],
                    "placement": {"x_cm": index * 350, "y_cm": 0},
                }
                for index, item in enumerate(linked)
            ],
        },
    )
    assert response.status_code == 201, response.text
    root = response.json()["id"]
    result = (
        await buyer.post(
            f"{API}/configurations/{root}/impact",
            json={"owned_product_id": linked[-1]["id"]},
        )
    ).json()
    assert result["before_status"] == "compatible"
    assert result["after"]["status"] == "incompatible"
    assert {item["rule"] for item in result["new_conflicts"]} == {
        "graph.requires_accessory"
    }
    assert {item["kind"] for item in result["affected_relationships"]} == {
        "depends_on",
        "requires_accessory",
    }
    assert {item["id"] for item in linked[:2]} <= set(result["revalidate_items"])
    result = (
        await buyer.post(
            f"{API}/configurations/{root}/impact",
            json={"owned_product_id": linked[0]["id"]},
        )
    ).json()
    assert result["candidates"]
    assert all(
        candidate["status"] == "compatible" for candidate in result["candidates"]
    )
    harmony = (
        await buyer.post(
            f"{API}/harmony",
            json={"owned_product_ids": [linked[0]["id"]], "product_ids": [table["id"]]},
        )
    ).json()
    assert 0 <= harmony["score"] <= 1
    assert harmony["evidence_coverage"] >= 0.7
    scores = {item["feature"]: item["score"] for item in harmony["components"]}
    assert scores["curated_complement"] == 1 and scores["visual_similarity"] is None
