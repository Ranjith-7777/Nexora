# Nexora progress

## Phase 1

The landing page, API liveness endpoint, and Docker Desktop stack are
operational. The frontend still checks liveness through the same-origin API
proxy and presents an unavailable state with retry.

## Phase 2

- Alembic revision `0001` creates 20 relational tables and seeds customer,
  seller, and admin roles. The [editable ER diagram](docs/database.md)
  documents the schema, historical price snapshots, and future extensions.
- Customers can register, sign in, update their profile, manage addresses,
  apply as sellers, and sign out. Administrators review and approve
  applications. Approved sellers can update their own seller profiles.
- Argon2id protects passwords. Opaque access and refresh cookies use
  server-side digest storage, exact-origin request checks, rotation, and
  revocation. See the [session and seller approval ADR](docs/adr/0002-server-side-sessions.md).
- Compose runs an Alembic job before the API. A separate readiness endpoint
  checks the database, while the existing health endpoint reports liveness.
  The development catalog seed and interactive administrator CLI are
  documented in the [README](README.md).

## Verification

| Check | Observed result |
| --- | --- |
| PostgreSQL-backed Pytest via `infra/test-backend.ps1` | 17 passed |
| Alembic | Fresh upgrade, repeat upgrade, drift check, test-only downgrade, and re-upgrade passed |
| Persistence | Constraints rejected negative or NaN prices, invalid quantities and role values, duplicate listings, and cross-seller order items. Order prices survived listing price edits. |
| Identity | Registration, duplicate rejection, Argon2id, login failures, unauthenticated access, expired and rotated tokens, simultaneous refresh, logout revocation, CSRF and role and ownership boundaries passed |
| Static checks | Ruff lint and format, ESLint, and Prettier passed |
| Frontend build | TypeScript and Vite production build passed locally and in Docker |
| Docker Compose | Configuration validated, migration exited 0, all five runtime services healthy, and Alembic reported `0001 (head)` |
| Existing local DB | The PostgreSQL OID, database name, and pgvector version matched before and after upgrade |
| Edge browser smoke on an isolated container stack | Mobile landing page and live API status, registration, failed and successful login, profile and address editing, refresh, denied access, seller approval, seller profile editing, and logout passed |
| Edge smoke on the main Compose stack | Landing page, proxy status, simulated failure, and retry passed |
| Development catalog seed | Ran twice on disposable PostgreSQL and kept exactly two sample variants |
| Interactive administrator CLI | Created an administrator with an Argon2id password hash on disposable PostgreSQL |

## Phase 3

- Catalogue review, search, category filters, pagination, seller comparison,
  and public product details use persisted canonical products and separate
  seller listings. The demo seed supplies 100 PC products, 108 furnishing
  products, and 312 offers from 5 synthetic sellers.
- Sellers can submit products and manage images, listings, prices, stock,
  delivery estimates, and orders. Admins review the shared catalogue and
  can approve, reject, or archive submissions.
- Buyers can manage a cart and place an INR checkout against the current
  quote. The backend computes totals and captures delivery address snapshots.
  PostgreSQL transactions protect reservations and idempotency,
  and simulated payments support declines and reversals.
- Migration `0002` adds the marketplace state on the original database.
  See the [API guide](docs/marketplace-api.md), [catalogue model](docs/catalogue-model.md),
  and [inventory transaction design](docs/inventory-transactions.md).

| Check | Observed result |
| --- | --- |
| PostgreSQL Pytest suite | 23 passed, including all 17 prior tests and 6 Phase 3 tests |
| Concurrency | One competing reservation and one competing checkout could obtain the final unit in the respective tests |
| Alembic | Fresh upgrade and rollback tests passed, and the existing database reached `0002 (head)` with no schema drift |
| Existing local DB | Database identity, pgvector version, and existing user count retained through migration |
| Live catalogue | 100 PC and 108 furnishing products returned through the Nginx API proxy, with generated artwork confirmed on demo records |
| Playwright in Edge | 3 passed. Covered mobile discovery, seller submission through customer checkout and shipment tracking, and registration, session rotation, authorization, onboarding, and logout regression |
| Phase 1 Edge smoke | Landing page, live API status, simulated failure, and retry recovery passed |
| Build and static checks | Ruff lint and format, ESLint, Prettier, TypeScript and Vite passed locally. Both Docker images built successfully. |
| npm audit | Updated the React Router lockfile resolution. The final audit reported zero vulnerabilities. |
| Docker Compose | Migration job exited 0 and all five runtime services reported healthy |

See [PLANS.md](PLANS.md) for the remaining work.

## Phase 4 — stage 4.1 baseline audit

Independently reran the previous requirements before changing implementation.
The PostgreSQL catalogue contained 208 products (100 PC, 108 furnishing),
312 listings, 5 sellers, 19 categories and 2 image records. Alembic reported
`0002 (head)` with no schema drift. All five runtime containers were healthy.
The disposable database suite passed 23 tests, Edge Playwright passed 3,
Ruff lint/format, ESLint, Prettier, TypeScript and Vite passed, and npm audit
reported zero vulnerabilities. The prior counts match. PRD.md was absent;
the Phase 4 brief supplies its requirements. No critical baseline failures.

### Stage 4.2 catalogue audit

Queried every product through the live catalogue. All 208 descriptions were
nonempty, all category attribute sets validated, 206 products had no image,
and the two locally generated images decoded successfully. Manual inspection
confirmed the chair and GPU associations; the hero is scene artwork and
excluded. The audit is recorded in [docs/image-audit.md](docs/image-audit.md).

### Stages 4.3–4.12 implementation checkpoint

Added the separated model, preprocessing, embedding persistence, background
index, retrieval, scene and ranking modules under `nexora/intelligence`.
Migration 0003 and all original regression tests passed against disposable
PostgreSQL. The controlled encoder integration tests verified idempotent
indexing, strict price and category filters, incompatible model exclusion,
image validation, authorization, and regeneration after seller edits.
The latest run before real-model tests was 26 passed and 1 explicitly skipped.
The Docker base stack migrated successfully. Keyword search remained
available when intelligence was disabled.

The real CPU Torchvision scene model completed its first evaluation on the
existing workspace hero. It detected a chair and a TV-class screen. The cold
run (including initial checkpoint download) took 36.04 seconds, warm run
0.061 seconds, and the measured process RSS was 391.6 MiB. The structured
results are in [scene-evaluation.json](docs/scene-evaluation.json).

The OpenAI ViT-B/32 QuickGELU checkpoint was downloaded and verified by
SHA-256. The real CPU model generated 208 text and two photo vectors on
both the benchmark and the live Compose stack.

### Stage 4.13 baseline benchmark

The reproducible benchmark has 117 records, 19 reserved for tuning, and 98
evaluation records. Conventional keyword evaluation ran on 95 text and
constraint cases. Precision@5 was 1.00 for direct category keywords, and
0.00 for natural-language and price-constrained natural-language queries.
No hard-filter violations were observed. The grouped measurements and
individual results are in [benchmark-keyword.json](docs/benchmark-keyword.json).
The two available visual records make broad visual retrieval conclusions
unsupportable. The expanded real-model evaluation covers 102 held-out records.

### Phase 4 acceptance

Complete and verified. The [capability audit and benchmark](docs/phase4-report.md)
record all 13 requested capabilities and measured limitations. The real-model
suite passed 27 tests, and real-model Compose Playwright passed 5 tests. Alembic
reported no new upgrade operations. Ruff, ESLint, Prettier, TypeScript and Vite
passed. Each unchanged embedding survives unrelated edits. The proposed 85%
natural-language Precision@5 target remains open. Hybrid achieved 48.1% with
23.7% Recall@5, 44.29 ms p50 and 139.35 ms p95. Measured hard-filter violations
were zero.

## Phase 5 — Compatibility and personal ownership

Migration `0004` adds canonical typed relationships, customer-owned products,
PC and room configurations, and owner-constrained membership. PC validation
reports the configured support, physical fit, interface and power evidence.
Room checks use measured bounds, placement, clearance, dependencies and
customer requirements. Visual harmony separates component scores and embedding
similarity. The replacement preview traverses affected dependencies and checks
available alternatives against the full configuration. The workspace and
product graph use the live backend APIs.

See the [compatibility guide](docs/compatibility.md) for constraints, private
upload handling, scoring and the limits of the catalogue data and fit model.

Phase 5 acceptance passed. The real-model Pytest suite passed 45 tests. The
real-model Playwright suite passed 6 tests, including private ownership and
photos, the graph, room and PC reports, harmony, and replacement impact.
Fresh upgrade, downgrade and re-upgrade passed on disposable PostgreSQL.
The existing environment reached `0004` without schema drift. All five
runtime containers were healthy and the original 208 text and 2 image
vectors remained ready. Ruff, ESLint, Prettier, TypeScript and Vite passed.

## Phase 6 — Constraint-based multi-objective bundle optimization

Implemented read-only bundle planning against approved stocked INR offers and
customer-owned items. Results pass the Phase 5 evaluator and the configured
budget, delivery and seller limits. Non-dominated results cover five
objectives, with a selected primary ordering and evidence for compatibility,
shop prices and reusable products. The planner reports missing specifications
and limits on searched offers or combinations. No schema revision was needed.

The [planner benchmark](docs/bundles.md#reproduce-measured-performance) ran
twelve warm trials per scenario. Two- and three-item furnishing searches
took 18.44 and 122.80 ms at p50, reaching 19.21 and 167.81 ms at p95.
The four-item room and six-component PC benchmarks hit the 8,000-state search
limit. The former returned verified bundles. The PC demo had no verified
bundle in the measured search, partly due to incomplete specifications.
A PostgreSQL fixture with a fully specified saved PC verified selection of
a compatible listed GPU over a cheaper GPU that exceeded cabinet clearance.

| Final verification | Observed result |
| --- | --- |
| Pytest against disposable PostgreSQL | 50 passed with real OpenCLIP and scene detection enabled. |
| Playwright in Microsoft Edge | 7 passed against the intelligence-enabled stack, including bundle constraints, ownership, retrieval, checkout and seller regressions. |
| Migrations | Fresh upgrade, downgrade and re-upgrade passed. The persistent environment remains at `0004` with no Alembic schema drift. |
| Static and production build | Ruff lint and format, ESLint, Prettier, TypeScript and Vite passed. |
| Dependencies | npm and the auditable PyPI packages reported no known advisories. The CPU Torch packages were checked by normalized release version separately. |
| Docker | Both API targets and the frontend built. The base API exposed bundle planning with inference disabled. The intelligence overlay kept all five runtime services healthy. |

Phase 6 passed the planned checks. The planner is a preview. The subsequent
workflow phases listed in [PLANS.md](PLANS.md) remain separate.

## Phases 4–6 hardening

The [retrieval audit](docs/retrieval-hardening.md) quantified original failure
patterns and measured the revised PostgreSQL full-text, category-aware,
structured and dense ranking on separate cohorts. Across 57 established
natural-language cases, Precision@5 rose from 48.1% in the historical run to
94.7%, with Recall@5 at 45.5%. Across 19 independently phrased requests,
Precision@5 rose from 23.2% to 24.2% using the same current catalogue.
Hard-filter violations were zero. The model generated 208 text and 55 image
vectors. Held-out visual and composed queries found the exact synthetic SKU
within the first five in all 18 cases of each mode.

The [CP-SAT comparison](docs/solver-hardening.md) used reproducible stocked
fixtures with independently checked reference bundles. The previous search
reached its limit without solving the six-purchase gaming scenario and
eight-component workstation. CP-SAT found a verified bundle in all five runs
of each, at 34.60 and 29.76 ms p50, respectively. The intentionally
incompatible build and insufficient-budget PC were both proven infeasible.

## Phase 7 — Shopping Mission Control

Migration `0005` adds private missions, immutable bundle versions, sequenced
events, and checkout links. The workspace supports natural-language category
suggestions, structured edits, private reference analysis, product locks,
multiple plan versions, explicit approval, and simulated orders. Budget and
requirement progress update from transactional events and linked orders.
The Phase 7 gate passed with 54 real-model backend tests and 8 Playwright
tests, including mission creation through fulfilled delivery. The existing
environment reached `0005` without drift.

## Phase 8 — Shopping Time Machine and Explainable Shopping Decisions

The [time machine](docs/time-machine.md) reconstructs mission state through a
selected event, explains the evidence and scope of a stored solver decision,
compares version deltas, and restores requirements into an unapproved draft.
Historical plan snapshots and fulfillment remain intact. No new migration was
needed.

| Final verification | Observed result |
| --- | --- |
| PostgreSQL Pytest with real models | 55 passed, including migration rollback/re-upgrade, compatibility, solver, mission accounting, and history restoration. |
| Playwright with real models | 8 passed, including the mission wizard, event replay, bundle comparison, draft restoration, explicit approval, simulated checkout, delivery, and the prior marketplace and retrieval flows. |
| Static and build checks | Ruff lint and formatting, ESLint, Prettier, TypeScript, and the Vite production build passed. |
| Container and schema checks | Both API build targets and the frontend built. The base target serves mission APIs with inference disabled. The live intelligence deployment runs at Alembic revision `0005` without drift. |
| Dependencies | `pip check` passed. npm and the auditable PyPI packages reported zero known advisories. The CPU Torch packages have a separate normalized release audit. |

Remaining measured limits are the independent paraphrase cohort, the
synthetic visual ground truth and the optimizer's disclosed candidate and
time bounds. See the [retrieval audit](docs/retrieval-hardening.md) and
[solver comparison](docs/solver-hardening.md).

## Handover and Phase 9

The independent checkout audit is in [project-audit.md](docs/project-audit.md).
The unchanged baseline passed 55 real-model backend tests and eight browser
tests after Docker Desktop was restarted. Phase 9 added durable queue
processing, versioned twin observations, risk and dependency evidence, and
interactive PC and measured room layouts. Revision 0006 migrated the
existing database with no schema drift. All 57 backend and eight browser
tests passed, including actual stock and price changes, worker retry,
duplicate projection suppression, and the browser twin after fulfillment.
Ruff, ESLint, Prettier, TypeScript and production build passed. All six
Compose runtime services were healthy, including the independent worker.

## Phase 10 — Autonomous recovery

Revision 0007 adds versioned recovery proposals driven by twin risks.
Coverage includes stock, price, delivery, reservation expiry, cancellation,
partial fulfillment, no alternatives, stale concurrent inventory and retry.
The customer explicitly approves and applies new simulated purchases.
All 60 backend tests and nine browser tests passed. The browser exercised
automatic proposal generation after a stock change, approval and application.
The [recovery benchmark](docs/recovery.md) found verified alternatives in
20/20 feasible runs, with zero measured hard constraints violated and
223.41 ms maximum proposal wall time. The infeasible case returned no
bundle in five runs. Simultaneous application reused one checkout.

## Phase 11 — Programmable shopping contracts

Revision 0008 adds typed policy versions and evaluation history. Explicit
authorization binds the current approved bundle, spending cap, expiry and
delivery address. Worker-driven evaluation executes only authorized
simulated purchases, or records a mission notification.
Revocation, conflicting rules, waiting conditions and idempotence are
covered by tests. The initial Phase 11 gate passed 62 real-model backend
tests and ten Playwright tests, with migration drift and Compose health
checks passing. See [contracts](docs/contracts.md).

The expanded contract gate subsequently passed 63 real-model backend tests.

## Phase 12 — Reverse marketplace and transaction orchestration

Revision 0009 delivers buyer requirement requests, invitations, seller-owned
bids, constrained cross-seller compositions, explicit acceptance, bounded
idempotent simulated attempts and compensating cancellation. The integration
test exercises two sellers, an actual simulated decline and successful retry,
duplicate attempts, and cancellation of both orders. All 64 real-model
backend tests and 11 Playwright journeys passed, including the mobile buyer
request and seller bid flow. Ruff, ESLint, TypeScript and Vite passed. The
intelligence Compose stack is healthy and Alembic reports no schema drift.
See [sourcing](docs/sourcing.md).

## Phases 13–14 — Hardening, performance, deployment & final acceptance

Revisions `0010`–`0012` complete transaction lock-ordering hardening, scoped
PostgreSQL twin triggers, standalone intelligence indexing worker, graceful
worker shutdown, Redis-backed fail-closed rate limiting, Nginx/body-limit
hardening, session pruning, pgvector HNSW + PostgreSQL FTS GIN indexes,
calibrated soft-prior functional retrieval (`89.5%` / `92.6%` / `88.4%` P@5 on
independent, generalization, and blind held-out cohorts), React route-level
code splitting, GitHub Actions CI, `compose.prod.yaml`, Prometheus metrics,
and deployment/acceptance documentation. All **77** real-model Pytest tests
(`NEXORA_REAL_MODEL_TESTS=1`) and all **11** real-model Playwright E2E tests
(`NEXORA_E2E_INTELLIGENCE=1`) passed with zero schema drift at `0012 (head)`.
See [Phase 13 hardening](docs/phase13-hardening.md),
[Phase 14 acceptance](docs/phase14-acceptance.md), and
[final benchmark report](docs/final-benchmark-report.md).

## Phase 15 — Premium UI/UX Transformation

Completed across Checkpoints 15.1–15.5 on branch `phase15-ui-transformation`:

- Introduced a unified light-first design system (`styles.css`, `forms.tsx`) with self-hosted **Plus Jakarta Sans Variable** and **Inter Variable** fonts, `tabular-nums`, semantic status badges, empty states, skeletons, and confirmation dialogs.
- Redesigned the responsive app shell (`App.tsx`) with a `64px` desktop header and accessible `< 1024px` mobile navigation drawer.
- Redesigned the storefront, catalogue, product details, AI Discovery workspace, Autonomous Mission Suite (Mission Control, Bundle Planner, Compatibility, Digital Twin, Time Machine, Recovery, Contracts, Reverse Marketplace), Seller/Admin workspaces, Cart/Checkout/Orders, and Account/Access views.
- Final gate: Ruff passed, **77/77** real-model Pytest tests passed (`NEXORA_REAL_MODEL_TESTS=1`), ESLint/Prettier/TypeScript/Vite build passed (`index` JS `299.11 kB` / `93.44 kB` gzip), and **11/11** real-model Playwright E2E tests passed (`NEXORA_E2E_INTELLIGENCE=1`).
- See [the Phase 15 design spec](docs/phase15-design-spec.md) and [Phase 15 final report](docs/phase15-final-report.md).

## UI redesign — flat landscape look

Replaces the Phase 15 visual style; routes, API calls and accessible names are
unchanged.

- `styles.css` holds the tokens, the five scenes (`day`, `dawn`, `gold`,
  `evening`, `receipt`) and the shared components. The font is self-hosted
  **Anek Latin Variable**.
- `scenery.tsx` and `parts.tsx` hold the drawings. Products without a photo now
  show a drawing of their category.
- `HomePage.tsx` is the new home page. `cable.ts` draws its scroll story in
  WebGL. With reduced motion or no WebGL, the story is plain text.

## Marketplace release

The shop, setups, seller and administrator pages were rebuilt, with retail
features behind them (migration `0013`): lists, guest carts, promotions,
returns, reviews, support, alerts and reports. The home page tells one 3D story.
Routes, evidence, open items and the next action are in the
[release record](docs/nexora-release.md).
