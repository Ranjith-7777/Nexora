# ADR 0001 — Start with a modular monolith

**Status:** Accepted

## Context

Catalog, inventory, checkout, and mission recovery will evolve together.
Stock reservations and seller orders need coherent transaction boundaries,
while optimization and recovery can take longer than an HTTP request. The
development environment must run on a Windows laptop.

## Decision

Build one FastAPI application with modules organized around business
capabilities and shared PostgreSQL infrastructure. Keep each module's write
models under its ownership and expose application services and versioned
events. Run Celery workers as separate processes using the same domain code
when durable workflows arrive. Publish events through a transactional outbox
when a database change and its downstream notification must stay consistent.

## Alternatives

Microservices would enable independent scaling and deployment, at the cost of
network failure modes, distributed consistency, version coordination, and
more local infrastructure. An unstructured monolith would be quick to start,
but shared writes and implicit dependencies would make feature ownership and
future extraction harder.

## Consequences

The API has one deployment lifecycle and a shared database failure boundary.
Modules need explicit ownership and tests to keep shared storage from
becoming a coupling point. Workers can scale independently of HTTP traffic.
Revisit extraction when measured saturation, release cadence, ownership, or
isolation requirements justify it. Search or compute-heavy planning can be
candidates once their inputs, outputs, and operational costs are understood.
