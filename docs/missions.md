# Shopping Mission Control

Customers can open **Shopping Missions** to create a persistent plan, compare
alternatives, approve one version, place simulated orders against that version,
and track which requirements have been satisfied. The marketplace cart
remains independent.

## Intent and planning

The deterministic parser proposes supported product categories from
recognizable phrases. A PC build phrase proposes eight common workstation
categories. Customers can edit the proposed requirements, set exact
attributes or preferences, reuse a saved configuration, or lock a product,
listing, or owned item. Budget, delivery date, and required room
measurements come from the customer. Incomplete requirements display the
missing input. The optional reference image is decoded in memory. The
mission stores its pixel hash, dimensions, colour evidence, and optional
scene detections. Original image bytes are discarded after processing.
Customers can add detected categories to the structured requirements.

Each generated alternative receives a monotonically increasing bundle
version with the plan generation, requirement revision, catalogue and
price snapshots, objective results, compatibility findings, solver status,
and generation reason. An unsuccessful search records its evidence and
possible constraint changes. Editing a requirement or lock clears approval
and preserves every earlier version.

## Lifecycle

| State | Allowed successor states |
| --- | --- |
| DRAFT | PLANNING, CANCELLED |
| PLANNING | DRAFT, AWAITING_APPROVAL, FAILED |
| AWAITING_APPROVAL | DRAFT, PLANNING, APPROVED, CANCELLED |
| APPROVED | DRAFT, PLANNING, PURCHASING, FULFILLED, CANCELLED |
| PURCHASING | PARTIALLY_FULFILLED, FULFILLED, AT_RISK, FAILED |
| PARTIALLY_FULFILLED | FULFILLED, AT_RISK |
| AT_RISK | PARTIALLY_FULFILLED, FULFILLED, CANCELLED |
| FAILED | DRAFT, PLANNING, CANCELLED |
| FULFILLED or CANCELLED | Terminal |

A purchase checks the latest customer's explicit approval, current stock,
price and delivery estimate, private owned items, compatibility, and
remaining spend. The shared simulation service reserves stock and calculates
amounts inside the same transaction as mission and order updates. A mission
purchase has a stable idempotency key, and its order links do not change the
customer's existing cart.

The budget dashboard tracks the authorized cap, selected estimate,
reservation, confirmed spend, remaining amount, and refunds. The synchronous
simulated reservation settles in the checkout transaction. Its reservation
and confirmation or release are also recorded as mission events. The same
money therefore never appears as both reserved and confirmed in a committed
budget view.

Fulfillment uses purchased listing quantities linked to each requirement.
Shipped orders remain outstanding until delivery. A validated owned item
satisfies only its assigned requirement. A cancelled order reverses its
simulated payment and creates a mission risk event. The refresh action checks
for undelivered requirements past the deadline. There are no autonomous
purchase or recovery actions.

## API

All paths are under `/api/v1/missions`. Private reads and writes are scoped
to the authenticated customer, and mutations require the marketplace's
same-origin headers.

| Method and path | Purpose |
| --- | --- |
| `GET /`, `POST /` | List or create the customer's missions. Use the exact API collection path without a trailing slash. |
| `GET /{id}` | Current requirements, plan versions, budget, order milestones, and sequenced events. |
| `PUT /{id}/requirements` | Record a new requirement revision. |
| `PUT /{id}/reference` | Validate a private reference upload and store derived evidence. |
| `PUT /{id}/lock` | Lock an option to a requirement slot. |
| `POST /{id}/plan` | Invoke the bundle optimizer and append plan versions. |
| `POST /{id}/approve` | Approve a feasible alternative from the current generation. |
| `POST /{id}/purchase` | Place approved simulated orders against the selected address. |
| `POST /{id}/refresh`, `POST /{id}/cancel` | Reconcile fulfillment and deadline events, or cancel when orders allow. |

Revision `0005` stores missions, immutable bundle snapshots, sequenced
events, and checkout links. Seller and customer order transitions append
their corresponding mission events in the order transaction. Application
locking serializes writes to a mission and uniqueness constraints enforce
the event sequence, version numbers, and idempotent checkout linking.
