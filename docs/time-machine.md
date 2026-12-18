# Shopping Time Machine and decision explanations

Every mission exposes a customer-only **Shopping Time Machine**. Pick a
sequenced event to reconstruct the state at that point, including the goal,
requirements, visible and approved versions, order statuses, fulfilled
requirements, and recorded financial movements. The replay reads the
historical ledger and selected bundle snapshots. It does not look up current
catalogue prices to fill historical gaps. If an older cancellation event did
not record the refund amount, that portion of the budget is shown as unknown.

Plan comparisons use immutable versions. They show the differences in
requirements, selected products and offers, cost, delivery estimates,
seller count, owned reuse and matched preferences. Each explanation shows
the recorded priority, objective results, eligible candidate counts,
compatibility findings, search limits, and any missing evidence or proposed
constraint changes. An infeasible or unknown attempt preserves its solver
evidence and does not acquire a fabricated bundle.

Restoring an earlier version copies its requirements, authorized budget and
delivery date into a new draft revision before purchasing. An expired delivery
date requires an explicit replacement. Restoration preserves current mission
identity and intent, leaves old bundle versions immutable, and clears approval.
Regeneration checks live offers and compatibility. The customer must review
and approve the new version before placing simulated orders.

| API under `/api/v1/missions/{id}/history` | Behavior |
| --- | --- |
| `GET ?through={sequence}` | Replay through the selected event. Omit the sequence for the latest committed event. |
| `GET /versions/{number}` | Explain one recorded solver decision and show whether the customer approved it. |
| `GET /compare?previous={number}&current={number}` | Compare historical constraints, product selections, and price, delivery and reuse differences. |
| `POST /restore` | Restore requirements from a version into a new draft. Accepts `version` and an optional `deadline`. |

Endpoints use the same private mission ownership checks as Mission Control.
Replay and comparison are read-only. Restoration uses the normal revision
transaction with a source-version event. Phase 8 adds no schema migration.
