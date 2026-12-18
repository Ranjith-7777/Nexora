# Constraint-based solver hardening

The original planner selected up to 32 offers per slot, then checked most
compatibility only at complete search leaves. In the previous six-component
PC benchmark, it reached 8,000 states after evaluating 7,462 configurations.
The catalogue lacked required RAM, motherboard, power, connector or fit
evidence for many combinations. The demo seed now documents an explicit
compatible synthetic SKU set. Unknown specs in other SKUs remain unknown.
The updated fixture uses the same candidate pools to compare CP-SAT against
the previous solver before attributing any improvement to the algorithm.

Each requirement slot gets one offer or owned-item assignment. The solver
imposes exact INR paise budget, available listing quantities, seller counts
and restrictions, delivery limits, and product, seller-offer or owned-item
locks. A retained owned item is fixed and has zero new cost. Compatibility
screens missing mandatory specifications and incompatible pairs, and the
existing domain evaluator revalidates complete candidates for aggregate and
graph rules before display. The solver can exclude incompatible product
selections across seller alternatives and search again instead of repeating
the same failure. Slot preferences and room preferences measure relevance.
Declared hardware specifications provide bounded performance proxies.
Structured colours, materials, styles and textures provide harmony points.
The chosen priority also supports spend, speed, seller count, and reuse.
No scored feature waives a hard constraint. [OR-Tools CP-SAT reference](https://developers.google.com/optimization/cp/cp_solver)

| Solver status | Meaning |
| --- | --- |
| OPTIMAL | Best verified result proved for the fully searched candidate scope and chosen primary objective. |
| FEASIBLE | Verified bundle found, with no complete optimality proof or with a truncated candidate pool. |
| INFEASIBLE | The evaluated complete candidate scope could not satisfy the encoded and verified constraints. |
| UNKNOWN | Timeout, incomplete shortlist, or missing specifications prevents an infeasibility claim. |

Returned alternatives include price, delivery, vendor count, selection-level
evidence and scored preferences. Candidate pools and solving time remain
bounded. The UI shows possible constraint changes when a verified bundle
cannot be found. It does not silently relax constraints.

## Five-run comparison

Feasible reference combinations were explicitly assembled from documented
synthetic parts and checked against the domain evaluator and stocked offers
before the solver comparison. The six-purchase gaming fixture retains a
validated graphics card and boot storage. The standalone workstation buys
all eight components. The new solver found a verified bundle in all five
runs of each feasible scenario, with zero measured hard violations.

| Scenario | Previous p50 ms | CP-SAT p50 ms | CP-SAT p95 ms | CP-SAT status |
| --- | ---: | ---: | ---: | --- |
| Six-component PC core | 643.75 | 30.78 | 108.46 | OPTIMAL |
| Gaming PC with six purchases and two reused components | 904.01 | 34.60 | 96.61 | OPTIMAL |
| Eight-component workstation | 877.64 | 29.76 | 32.48 | OPTIMAL |
| Intentionally incompatible locked PC | 26.96 | 25.99 | 28.03 | INFEASIBLE |
| PC over the spending cap | 11.52 | 11.65 | 19.33 | INFEASIBLE |
| GPU upgrade with owned workstation components | 13.90 | 13.47 | 13.77 | OPTIMAL |
| Four-item bedroom | 21.72 | 20.71 | 56.69 | OPTIMAL |
| Seven-item interior | 31.53 | 34.42 | 67.66 | OPTIMAL |
| Competing seller offers | 8.49 | 10.30 | 15.28 | OPTIMAL |

The previous bounded search returned no verified bundles for the first three
cases within its state limit. This does not imply a latency advantage for
every smaller scenario. For objective scores, discovery rates and alternative
counts, see [the raw comparison](bundle-solver-comparison.json).

Reproduce on disposable local PostgreSQL with:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra/benchmark-intelligence.ps1 -Planner
```
