# Autonomous mission recovery

The twin worker detects selected-offer disruptions, cancelled orders,
reservation expiry, price and delivery changes and stale owned evidence.
For a planned active mission it asks the recovery service to optimize a
replacement allocation. The service freezes committed and owned slots,
retains existing configuration members and seller cardinality constraints,
and searches outstanding slots under the remaining budget, deadline,
original hard attributes and product locks. It uses original product
identity and matching declared appearance attributes as preference evidence
while CP-SAT and compatibility validation enforce hard constraints.

Each proposal is persisted with the originating twin revision, observed
risks, dependency impact, solver diagnostics and candidate alternatives.
A fingerprint contains mission observations, current competing offers and
their specifications. New observations invalidate obsolete proposals.
Customers approve an alternative explicitly and then confirm application.
The service rechecks the live basis and locked allocation, purchases only
outstanding lines through the existing simulated checkout, writes an
immutable bundle version and links the new orders in the same transaction.
Prior delivered and in-flight orders are preserved. The mission counts
fulfilled requirements against the selected allocation and retains refunds
from cancelled orders. A repeated application key returns the existing
result; conflicting keys are rejected.

Routes under `/api/v1/missions/{id}/recovery` list proposals and accept
`POST /{number}/approve`, `POST /{number}/reject`, and
`POST /{number}/apply`. The application accepts an idempotency key and
delivery address for new simulated purchases. The development-only
administrator route `POST /api/v1/admin/recovery/demo-disruption`
accepts an explicitly synthetic listing ID and a labelled stock, price or
delivery failure. Use a disposable seed when demonstrating a disruption.

The twin's clock sees expired reservations without requiring another
inventory write. A delayed committed order is never silently replaced;
the customer must resolve it through the existing order lifecycle.
Expired deadlines and absent alternatives are surfaced as unavailable
proposals. The system does not remove original hard constraints.

## Reproducible measurement

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra/benchmark-intelligence.ps1 -Recovery
```

The isolated benchmark independently validates a stocked catalogue chair,
room fit and a second eligible seller quote before injecting disruptions.
Five runs per scenario measure live projection and proposal generation
inside the process, excluding queue polling and browser rendering:

| Scenario | Discovery rate | Median wall ms | Max wall ms |
| --- | ---: | ---: | ---: |
| Stock depletion | 100% | 119.37 | 223.41 |
| Price increase | 100% | 106.27 | 115.70 |
| Delivery estimate increase | 100% | 106.30 | 108.91 |
| Reservation expiry | 100% | 113.23 | 124.67 |
| No alternative | 0% (expected infeasible) | 108.91 | 131.83 |

All 20 independently feasible runs found a compatible allocation, with
zero measured hard-constraint violations. The fifth case was infeasible
in every run. These narrow synthetic fixtures do not establish market-wide
recovery quality. Detailed data is in [recovery-benchmark.json](recovery-benchmark.json).
Partial fulfillment and cancellation are exercised in integration tests.
