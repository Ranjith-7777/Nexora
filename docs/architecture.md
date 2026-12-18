# Nexora architecture

Nexora is an intent-driven multimodal commerce platform. A buyer describes an
outcome, such as a workstation for rendering within a fixed budget or a living
room that fits its dimensions and palette. Nexora turns the outcome into a
shopping mission, assembles explainable bundles across vendors, and follows
the mission through checkout, fulfillment, and recovery. Buyers can review
trade-offs and decide how much authority the system has to act for them.

Phase 1 delivered the liveness endpoint, landing page, and local platform
infrastructure. Phase 2 adds the relational foundation, authentication,
account management, and seller approval. See the
[database ER diagram](database.md) and [session and seller approval ADR](adr/0002-server-side-sessions.md).

## Planned capabilities

| Capability | Intended behavior |
| --- | --- |
| 1. Intent-to-Cart Engine | Turn a goal, budget, and constraints into a reviewable cart proposal. |
| 2. Visual Intent Shopping | Use a buyer-provided room or reference image to suggest products and styles. |
| 3. Multimodal Semantic Search | Retrieve and rank products from text, images, and structured filters. |
| 4. Environment-Aware Shopping | Use room dimensions, lighting, or workstation constraints to filter and explain choices. |
| 5. Personal Ownership Graph | Track owned items, compatibility, and reuse opportunities with buyer consent. |
| 6. Product Dependency Graph | Represent required, compatible, and conflicting products and attributes. |
| 7. Visual Harmony Engine | Score palette, material, and style coherence for furnishing bundles. |
| 8. Multi-Objective Bundle Optimizer | Enforce hard constraints and compare feasible bundles across cost, fit, quality, availability, and delivery. |
| 9. Shopping Time Machine | Replay past mission revisions, using the quotes, stock snapshots, and decision inputs recorded at the time. |
| 10. Explainable Shopping Decisions | Show why items were selected, which constraints mattered, and what alternatives trade off. |
| 11. Shopping Mission Control | Show mission status, decisions, approvals, alerts, and fulfillment progress. |
| 12. Self-Healing Shopping Cart | Revalidate plans after stock, price, or delivery changes and propose valid replacements. |
| 13. Visual and Functional Product Substitution | Rank replacements against role, appearance, compatibility, and user preferences. |
| 14. Programmable Shopping Contracts | Store versioned budget, substitution, and approval policies that govern permitted actions. |
| 15. Post-Purchase Mission Recovery | Replan after a return, delay, defect, or seller cancellation within the applicable policy. |
| 16. Reverse Marketplace | Customers publish requests and compare validated seller proposals. |
| 17. Collaborative Seller Fulfillment | Coordinate vendors on reservations, delivery windows, and exceptions with scoped access. |
| 18. Unified Multi-Vendor Checkout | Present one review flow and group seller-specific orders and tracking under the parent checkout. |
| 19. Failure-Resilient Transactions | Apply idempotency, durable state, retries, and compensations across partial failures. |
| 20. Autonomous Shopping Digital Twin | Maintain a versioned model of the buyer's mission, environment, ownership and fulfillment state, and replan within delegated limits. |

## Requirements

- Buyers can authenticate, browse vendor catalogs, manage carts, review
  prices and delivery, check out, and track orders. Sellers manage their
  listings, inventory, and fulfillment. Administrators manage seller onboarding
  and marketplace oversight.
- Shopping missions support PC/workstation builds and home furnishing. A
  proposal records its constraints, seller offers, alternatives, and approval
  policy. Changes that exceed delegated authority require buyer approval.
  Payment remains simulated until a dedicated integration is authorized.
- Enforce tenant and role boundaries and minimize stored personal and visual
  data. Plan buyer consent, retention, and deletion before accepting uploads
  or recording ownership. Restrict sellers to data needed for their offer or
  fulfillment assignment.
- Keep checkout changes atomic within a database transaction. Track asynchronous
  workflows durably, deduplicate requests and events, and reconcile partial
  failures with audited state transitions.
- Keep the UI responsive while longer jobs run with bounded retries and
  time limits. Set latency, recovery, and capacity targets once Phase 2 has a
  representative workload. Use typed contracts, structured logs, consistent
  errors, and correlation IDs for cross-process workflows as they are added.
- Support Windows Docker Desktop and a CPU-only, offline-capable intelligence
  path after dependencies and models are installed. Service integrations and
  model adapters remain optional. Keep the public UI keyboard accessible and
  expose actionable status text.

## System context and components

Buyers and sellers use one web app with role-specific views. Marketplace
administrators use restricted operations in the API. Payment providers and
carrier integrations are future external boundaries. Product photos and buyer
reference uploads will need access-controlled media storage before launch.

```mermaid
flowchart LR
    Buyer[Buyer] --> Web[React web app]
    Seller[Seller] --> Web
    Operator[Marketplace administrator] --> Web
    Web --> API[FastAPI modular monolith]
    API --> DB[(PostgreSQL and pgvector)]
    API -. cache .-> Redis[(Redis)]
    DB -. outbox relay .-> Broker[RabbitMQ]
    Broker -. tasks .-> Worker[Celery worker processes]
    Worker -. application services .-> DB
    Worker -. integrations .-> External[Payment and carrier adapters]
```

The web server proxies API requests. The API uses PostgreSQL for identity and
session persistence. Redis, RabbitMQ, and the planned worker connections
support later workflows.

## Module boundaries

| Module | Owns |
| --- | --- |
| Identity and seller management | Accounts, buyer and seller roles, seller membership, onboarding. |
| Catalog and inventory | Products, seller offers, stock, quotes, and reservations. |
| Search and visual intent | Versioned canonical product embeddings, structured eligibility, multimodal ranking and scene detection. See [intelligence architecture](intelligence.md). |
| Environment and ownership | Buyer environments, preferences, and owned items with consent controls. |
| PC and furnishing rules | Separate domain modules for compatibility, fit, dependencies, and domain-specific scoring. |
| Planning and optimization | Candidate bundles, objective trade-offs, substitution ranking, and decision explanations. |
| Missions and contracts | Mission revisions, approvals, policy enforcement, recovery, and the digital twin's read model. |
| Commerce and fulfillment | Carts, parent checkout, seller orders, simulated payment records, shipment status, and compensations. |
| Marketplace collaboration | Coordination of authorized sellers' existing listings, reservations and fulfillment. |

Use API routes and transport schemas at the HTTP boundary, application
services for use cases and transactions, domain code for invariants, and
persistence adapters for SQLAlchemy. Each module owns its write models and
exposes narrowly scoped queries or commands. Avoid cross-module updates to
persistence internals. Keep orchestration in the owning mission or checkout
service. Background entry points call the same application services so HTTP
and asynchronous execution enforce the same rules.

## Data flow and failure handling

1. The browser sends a structured goal and optional references. The mission
   service validates the request and stores a revision. Retrieval gathers
   candidate offers. Domain rules check compatibility and fit before the
   optimizer compares feasible bundles. The response records selections,
   alternatives, quote times, and assumptions.
2. At checkout, revalidate quote versions and reserve inventory using
   concurrency controls. Persist the parent checkout, seller orders, and an
   outbox record in one PostgreSQL transaction. Scope idempotency keys to the
   caller and logical operation. If stock changed, return a revalidation result
   and preserve the buyer's mission revision.
3. Relay committed outbox events to RabbitMQ. Publication or delivery may
   repeat, so workers deduplicate on event or operation ID and acknowledge
   after durable processing. Retry transient failures with backoff. Surface
   exhausted retries for operator review and reconciliation.
4. Fulfillment and price updates can trigger replanning. Recheck current
   facts and contract rules before applying a replacement. Record partial
   failures before releasing reservations or reversing simulated payments.
   Keep recovery resumable and expose each affected seller order to the buyer.

`GET /api/v1/health` reports HTTP liveness. `GET /api/v1/ready` checks the
migrated PostgreSQL role catalog before Compose starts the frontend.
An Alembic job runs before the API starts.

## Technology decisions

- React, TypeScript, Vite, and Tailwind give the UI a typed development workflow
  and static production assets. Vite proxies the API locally and Nginx proxies
  it in Compose, preserving same-origin browser requests.
- FastAPI and Pydantic define the HTTP contract and validate settings at app
  creation. SQLAlchemy pools PostgreSQL connections and gives each request a
  transaction. Alembic owns schema and baseline role changes.
- PostgreSQL holds authoritative mission and commerce state. pgvector keeps
  embedding retrieval close to catalog filters as search matures. Redis is
  for rebuildable caches. RabbitMQ and Celery will support durable asynchronous
  work with separately executable workers.
- OpenCLIP and Torchvision handle multimodal embeddings and scene detection
  on the optional intelligence runtime. Deterministic compatibility rules
  and NetworkX consume authoritative PostgreSQL relationship rows. Evaluate
  solver dependencies against the needs of bundle optimization.
- Compose provisions local dependencies with health checks and named volumes.
  Add Prometheus and Grafana once meaningful service and workflow metrics exist.
  [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order) ·
  [pgvector images](https://github.com/pgvector/pgvector#docker) ·
  [Modular monolith ADR](adr/0001-modular-monolith.md)

## Implementation roadmap

| Phase | Deliverable and exit criteria |
| --- | --- |
| 1. Foundation | Reproducible local stack, liveness endpoint, landing page, checks, and architecture. |
| 2. Persistence and identity | Core marketplace schema, Alembic lifecycle, accounts, revocable sessions, protected profiles and addresses, seller applications and admin approval. |
| 3. Marketplace workflows | Catalogue review, listings, inventory and reservations, carts, simulated checkout, tracking, and concurrency checks. See [Phase 3 API](marketplace-api.md) and [inventory transactions](inventory-transactions.md). |
| 4. Multimodal discovery | Image references and semantic retrieval, with relevant catalogue evaluation on both domains. |
| 5. Compatibility and ownership | Typed relationships, private PC and room configurations, visual harmony and change impact. See [compatibility](compatibility.md). |
| 6. Bundle optimization | Integer CP-SAT offer selection, approved compatibility, reusable items and measured comparison with the previous search. |
| 7. Shopping Mission Control | Versioned private goals, explicit approval, shared simulated checkout, and requirement-level progress. See [missions](missions.md). |
| 8. Shopping Time Machine | Replay mission events, compare recorded bundle evidence and restore requirements to a new draft. See [history replay and explanations](time-machine.md). |
| 9. Shopping Digital Twin | Transactional queue, independent projection worker, live risks, history and measured geometry. |
| 10. Recovery | Constraint-aware replacement proposals, explicit approval and idempotent simulated recovery. |
| 11. Programmable contracts | Typed rules, authorization, simulation and execution ledger. |
| 12. Multi-seller coordination | Reverse marketplace, collaborative fulfillment, seller optimization, unified multi-vendor checkout and resilient coordination. |
| 13–14. Hardening and validation | Security, performance, reliability, UI, deployment and final engineering evidence. |

## Testing strategy

Pytest covers liveness, error envelopes, configuration, identity and seller
policy. Integration tests use disposable PostgreSQL for migration lifecycle
and drift, ownership isolation, concurrent token rotation, audit events, and
relational constraints. Ruff, ESLint, Prettier, and the typed Vite build cover
static checks. Smoke-test Compose and the same-origin account lifecycle in a
real browser.

Add Pytest unit suites for domain rules and integration suites against real
PostgreSQL and RabbitMQ for migrations, concurrency, duplicate delivery,
reservation expiry, and compensation. Add Playwright journeys for catalog,
checkout, tracking, approval, and recovery as the flows become available.
Run lint, build, unit tests, and targeted integration tests in GitHub Actions
once a remote is in use. Track benchmark baselines for retrieval latency and
planning quality before tuning or adopting intelligence modules.
