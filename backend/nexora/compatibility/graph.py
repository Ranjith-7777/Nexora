from uuid import UUID

import networkx as nx
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from nexora.catalog.models import Product
from nexora.compatibility.evidence import Component, outcome
from nexora.compatibility.models import Relationship

REQUIRED = {"depends_on", "requires_accessory"}
SYMMETRIC = {"compatible_with", "incompatible_with", "alternative_to", "complements"}


def records(db: Session, ids: set[UUID], *, outgoing=False):
    predicate = Relationship.source_id.in_(ids)
    if not outgoing:
        predicate = or_(predicate, Relationship.target_id.in_(ids))
    return db.scalars(
        select(Relationship).where(predicate).order_by(Relationship.id)
    ).all()


def edge_view(edge: Relationship):
    return {
        "id": edge.id,
        "source_id": edge.source_id,
        "target_id": edge.target_id,
        "kind": edge.kind,
        "explanation": edge.explanation,
    }


def graph_view(db: Session, root: UUID, depth: int):
    seen = {root}
    frontier = {root}
    graph = nx.MultiDiGraph()
    graph.add_node(root)
    truncated = False
    for _ in range(depth):
        if not frontier:
            break
        edges = records(db, frontier)
        linked = {node for edge in edges for node in (edge.source_id, edge.target_id)}
        new = linked - seen
        available = set(
            db.scalars(
                select(Product.id).where(
                    Product.id.in_(new), Product.status == "approved"
                )
            )
        )
        room = 150 - len(seen)
        truncated |= len(available) > room
        frontier = set(sorted(available)[:room])
        seen.update(frontier)
        for edge in edges:
            if edge.source_id in seen and edge.target_id in seen:
                graph.add_edge(
                    edge.source_id, edge.target_id, key=edge.id, **edge_view(edge)
                )
    nodes = db.execute(
        select(Product.id, Product.name, Product.slug)
        .where(Product.id.in_(graph.nodes))
        .order_by(Product.name, Product.id)
    )
    return {
        "root": root,
        "depth": depth,
        "truncated": truncated,
        "nodes": [{"id": key, "name": name, "slug": slug} for key, name, slug in nodes],
        "edges": [edge for _, _, edge in graph.edges(data=True)],
    }


def configuration_findings(items: list[Component], edges: list[Relationship]):
    by_product = {}
    for item in items:
        if item.product_id:
            by_product.setdefault(item.product_id, []).append(item)
    findings = []
    for edge in edges:
        sources = by_product.get(edge.source_id, [])
        targets = by_product.get(edge.target_id, [])
        evidence = edge_view(edge)
        if sources and edge.kind in REQUIRED:
            findings.append(
                outcome(
                    f"graph.{edge.kind}",
                    bool(targets),
                    sources + targets,
                    edge.explanation,
                    evidence,
                )
            )
        if (
            sources
            and targets
            and edge.kind in {"compatible_with", "incompatible_with"}
        ):
            findings.append(
                outcome(
                    f"graph.{edge.kind}",
                    edge.kind == "compatible_with",
                    sources + targets,
                    edge.explanation,
                    evidence,
                )
            )
    return findings


def affected_products(
    db: Session, product_id: UUID | None, configuration_ids: set[UUID]
):
    """Follow required dependencies through approved or archived canonical nodes."""
    if product_id is None:
        return set(), []
    graph = nx.DiGraph()
    graph.add_node(product_id)
    dependency_edges = db.scalars(
        select(Relationship).where(Relationship.kind.in_(REQUIRED))
    ).all()
    graph.add_edges_from((edge.source_id, edge.target_id) for edge in dependency_edges)
    impacted = nx.ancestors(graph, product_id)
    relevant = impacted & configuration_ids
    affected_nodes = relevant | {product_id}
    for node in relevant:
        affected_nodes.update(nx.descendants(graph, node) & impacted)
    edges = {
        edge.id: edge
        for edge in records(db, {product_id})
        if edge.source_id in configuration_ids or edge.target_id in configuration_ids
    }
    edges.update(
        {
            edge.id: edge
            for edge in dependency_edges
            if edge.source_id in affected_nodes and edge.target_id in affected_nodes
        }
    )
    return relevant, [edge_view(edges[key]) for key in sorted(edges)]
