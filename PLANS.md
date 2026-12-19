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

## Phase 9 — Shopping Digital Twin

Persist synchronized mission observations using a transactional PostgreSQL
queue, independent worker, version history, risk detection and interactive
PC and measured room views.

Delivered and verified at revision 0006. See [digital twin](docs/digital-twin.md).

## Phase 10 — Self-healing cart and mission recovery

Generate and version constrained substitutions from disruptions; retain
committed products, validate current spend and obtain explicit approval.
Measure idempotence, feasible-fixture discovery and proposal latency.

Delivered and verified at revision 0007. See [recovery](docs/recovery.md).

## Phase 11 — Programmable shopping contracts

Version typed authorization rules with limits, simulation, evaluation and
idempotent execution history.

Delivered and verified at revision 0008. See [contracts](docs/contracts.md).

## Phase 12 — Reverse marketplace and transaction orchestration

Add customer requests, seller offers, explicit acceptance and unified
checkout with auditable reservation, compensation and reconciliation.

Delivered and verified at revision 0009. See [sourcing](docs/sourcing.md).

## Phases 13–14 — Hardening and final delivery

Completed and verified at revisions `0011`–`0012` on branch `phase13-14-hardening`.
See [Phase 13 hardening](docs/phase13-hardening.md),
[Phase 14 acceptance](docs/phase14-acceptance.md),
[final benchmarks](docs/final-benchmark-report.md),
[security audit](docs/security-audit.md), and
[deployment runbook](docs/deployment-runbook.md).

## Phase 15 — Premium UI/UX Transformation

Completed and verified across Checkpoints 15.1–15.5 on branch `phase15-ui-transformation`.
See [Phase 15 design spec](docs/phase15-design-spec.md) and
[Phase 15 final report](docs/phase15-final-report.md).

## Identity and operations (future deployment integrations)

- Add email ownership verification, password recovery, and MFA according to
  deployment needs.
- Terminate HTTPS TLS at the production edge/load balancer forwarding
  `X-Forwarded-Proto: https` in front of `compose.prod.yaml`.

The [architecture roadmap](docs/architecture.md#implementation-roadmap)
places mission planning, multimodal discovery, and the digital twin after
marketplace fundamentals.
