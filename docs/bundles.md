# Bundle planner

The current default solver is CP-SAT. The Phase 6 search and metrics below are
the historical baseline. See [solver hardening and comparative results](solver-hardening.md)
for the current architecture, status meanings and verified PC configurations.

Open **Bundle Planner** from the compatibility workspace. Start with a PC or
room configuration, or add the categories and placements needed for a plan.
Retained configuration members cost zero. Mark specific members for
replacement and add the desired replacement categories as slots. The planner
can consider other items owned by the same customer.

## API and constraints

`POST /api/v1/bundles/optimize` accepts a customer-authenticated request body.
It previews bundles and leaves the checkout state unchanged. The response
identifies listing IDs, SKUs, sellers, quantities, line subtotals, delivery
estimates, reused products, and compatibility evidence for every returned
bundle. Product links open the marketplace, where each seller offer can be
reviewed and selected.

| Input | Behavior |
| --- | --- |
| `domain`, optional `configuration_id` | PC or furnishing context. A saved configuration must belong to the caller and match the domain. |
| `replace_owned_product_ids`, `reuse_owned` | Exclude selected saved members and optionally allow additional owned items to fill slots. An owned item cannot fill two slots. |
| `budget`, `max_delivery_days`, `max_vendors` | Hard merchandise spend cap in INR, maximum seller delivery estimate and maximum number of distinct sellers. |
| `room` | Optional room dimensions and requirements. Defaults to those of a selected room configuration. |
| `slots` | Up to eight requested items. Each can specify category, placement, exact required attributes and preferred attributes. Repeat a category to request more than one. Maximum 30 total products including a saved configuration. |
| `priority`, `limit` | Choose cost, speed, seller count, preference matches or owned reuse as the first ordering criterion, and request up to eight results. |

Only active INR offers from approved sellers for approved products are
eligible. Availability subtracts existing stock reservations. The solver
counts repeated listings against stock, calculates the sum of exact decimal
prices, and uses the slowest seller estimate for bundle delivery.
Compatibility comes from the [Phase 5 evaluator](compatibility.md). An
unknown compatibility verdict cannot qualify for a verified bundle. Attribute
gates compare supplied values exactly after normalization. Soft preference
counts include per-slot and saved room preferences. The estimator uses the
marketplace's current simulated pricing, with checkout independently
revalidating price and stock.

## Search and ranking

The solver constructs deterministic candidate pools from the cheapest and
fastest catalogue offers and eligible private items. It searches the
smallest candidate pool first, pruning branches whose minimum remaining cost
exceeds the budget or whose stock, seller count, or ownership reuse constraint
cannot be met. It evaluates compatibility at complete assignments, records
missing inputs and common conflicts, and retains the non-dominated trade-offs
found across all five objectives.

The planner reads up to 120 low-price offers per category and adds up to 32
fast offers when that category exceeds the initial limit. It retains up to
32 eligible choices per slot and visits at most 8,000 search states per
request. Diagnostics disclose shortlist and search limits. A bounded result
has no guarantee of being the market-wide optimum. In the demo catalogue
some PC product specifications remain incomplete. Furnishing measurements
are the declared room and simple footprint model in the compatibility guide.
Compatibility is keyed to canonical product specifications, so catalogue
variants must share those specifications for bundle decisions to apply.

## Reproduce measured performance

From a running Compose stack with the demo catalogue seeded:

```powershell
docker compose exec -T backend python -m nexora.bundles.benchmark --iterations 12
```

The benchmark makes read-only planner calls against the catalogue. Its timed
scope covers candidate SQL, compatibility validation, and ranking from
inside the service. HTTP and browser rendering are outside the measurement.
Measured on the local Compose stack with twelve warm runs per case.

| Case | p50 | p95 | Result |
| --- | ---: | ---: | --- |
| Two furnishings | 18.44 ms | 19.21 ms | 162 feasible assignments evaluated, 3 returned. |
| Three furnishings | 122.80 ms | 167.81 ms | 1,656 feasible assignments evaluated, 5 returned. |
| Four furnishings | 600.27 ms | 756.86 ms | 7,315 feasible assignments evaluated before the search limit, 5 returned. |
| Room too narrow | 16.45 ms | 19.04 ms | All 162 evaluated assignments failed fit. |
| Six catalogue PC components | 675.01 ms | 742.32 ms | Search limit reached. No verified bundle among 7,462 evaluated assignments, including 375 with unknown specifications. |

See the [raw benchmark results](bundle-benchmark.json) for candidate counts,
pruning and the initial run timings.
