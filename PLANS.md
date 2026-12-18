# Nexora plans

## Phase 4 — Multimodal discovery

The [acceptance audit](docs/phase4-report.md) records the real-model verification
and quality limitations.

## Phase 5 — Dependency graphs, ownership and compatibility

Persist typed catalogue relationships and private customer configurations.
Validate PC and furniture compatibility, score visual harmony, and explain
upgrade and replacement impact. Verify backend, migration, browser and
marketplace regression checks before beginning Phase 6.

Delivered and verified. See the [Phase 5 implementation](docs/compatibility.md)
and [verification results](PROGRESS.md#phase-5--compatibility-and-personal-ownership).

## Phase 6 — Constraint-based multi-objective bundle optimization

Use verified compatibility and catalogue offers to construct purchasable
bundles under budget, availability, fit and functional constraints. Account
for reusable owned items and rank feasible trade-offs across cost and stated
preferences. Explain results and missing evidence, measure solver performance,
and keep checkout user-initiated and simulated.

Delivered and verified. See the [planner API and measured limits](docs/bundles.md).

## Phase 7 — Shopping Mission Control

Persist customer-owned shopping goals, requirement revisions, generated plans,
explicit approvals, budget accounting, simulated orders, and requirement-level
fulfillment. Verified the full lifecycle, including cancellation, declined
payment, and customer isolation. See the [mission guide](docs/missions.md).

## Phase 8 — Shopping Time Machine and Explainable Shopping Decisions

Replay the verified mission history and compare immutable plan versions.
Explain changes in cost, delivery, seller selection, reuse, and compatibility
from the recorded evidence. Restore historical requirements to a new draft
revision, with current compatibility and offers checked on regeneration and
fresh approval required for a simulated purchase.

See the [history and explanations guide](docs/time-machine.md).

## Later phases

1. Add a separate Celery process and transactional outbox with the first
   durable workflow. Introduce event-driven stock changes, a shopping digital
   twin, and recovery policies as their use cases arrive.
2. Extend the current simulated multi-seller checkout with independent vendor
   reconciliation, compensation, and recovery when transactions cross service
   boundaries. Keep real payment integration separately authorized.

## Identity and operations

- Add email ownership verification, password recovery, session expiry cleanup,
  and MFA according to deployment needs.
- Configure HTTPS and credential-attempt limits at the production ingress.
- Add GitHub Actions once a remote is in use. Run the PostgreSQL-backed suite,
  frontend checks, and browser smoke tests in CI.

The [architecture roadmap](docs/architecture.md#implementation-roadmap)
places mission planning, multimodal discovery, and the digital twin after
marketplace fundamentals.
