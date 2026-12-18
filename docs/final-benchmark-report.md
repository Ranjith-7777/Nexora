# Nexora Final Benchmark Report

All Phase 13–14 measurements below were collected on Windows 11 with Docker Desktop (PostgreSQL 16 + pgvector, Redis 7) against freshly rebuilt images and disposable databases.

## 1. Retrieval Generalization (`ViT-B-32-quickgelu/openai`, CPU)

| Cohort / Method | Queries | P@1 | P@5 | R@5 | NDCG@5 | Constraint Violations | p50 (ms) | p95 (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `keyword/functional` | 19 | 1.0000 | 1.0000 | 0.4773 | 1.0000 | 0.0000 | 52.50 | 1036.34 |
| `semantic/functional` | 57 | 0.9474 | 0.9474 | 0.4553 | 0.9474 | 0.0000 | 50.79 | 143.85 |
| `constraint/functional` | 23 | 0.5652 | 0.4261 | 0.4900 | 0.5652 | 0.0000 | 32.19 | 36.69 |
| `independent_text/functional` (Before → After) | 19 | 0.5789 → **0.8947** | 0.5474 → **0.8947** | 0.2616 → **0.4290** | — → **0.8947** | 0.0000 | 105.04 → **51.34** | 253.42 → **134.98** |
| `generalization_text/functional` (Before → After) | 19 | 0.5789 → **0.8947** | 0.5474 → **0.9263** | 0.2581 → **0.4396** | — → **0.9226** | 0.0000 | 148.16 → **50.63** | 428.03 → **134.94** |
| `holdout_text/functional` (blind held-out) | 19 | **0.8947** | **0.8842** | **0.4236** | **0.8835** | 0.0000 | **52.16** | **133.85** |

*Note:* `constraint/functional` P@5 (`0.4261`) reflects sparse stocked inventory under strict attribute/price filters (`coverage = 0.5652`), with zero filter violations (`0.0000`). Synthetic `render_image` and `render_composed` cohorts evaluate rasterized SKU matching rather than real-world photographs.

## 2. CP-SAT Bundle Optimization (`docs/bundle-solver-comparison.json`)

| Scenario | Engine | Discovery Rate | p50 (ms) | p95 (ms) | Violations |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `six_component_gaming_core` | Previous bounded search | 0.00 | 637.79 | 676.73 | 0 |
| `six_component_gaming_core` | **CP-SAT** | **1.00** | **22.81** | **58.07** | **0** |
| `gaming_pc_six_purchases_two_reused` | Previous bounded search | 0.00 | 970.23 | 2159.70 | 0 |
| `gaming_pc_six_purchases_two_reused` | **CP-SAT** | **1.00** | **82.64** | **194.23** | **0** |

## 3. Self-Healing Recovery (`docs/recovery-benchmark.json`)

| Disruption | Discovery Rate | Median Wall (ms) | Max Wall (ms) | Hard Violations |
| :--- | :---: | :---: | :---: | :---: |
| `stock` | 1.00 | 36.09 | 133.01 | 0 |
| `price` | 1.00 | 34.82 | 36.12 | 0 |
| `delay` | 1.00 | 35.48 | — | 0 |

## 4. Model Overhead, Container Memory & HTTP Concurrency

- **OpenCLIP (`ViT-B-32-quickgelu`) cold start:** Reduced from `12005.12 ms` to `5270.24 ms` (warm text encoding `48.29 ms` → `20.53 ms`), plus background `prewarm()` on API startup.
- **Production Compose (`compose.prod.yaml`, `NEXORA_INTELLIGENCE_ENABLED=true`) container memory (`docker stats --no-stream`):**
  - `backend`: `1.179 GiB / 1.5 GiB` (`78.58%`)
  - `intelligence-worker`: `1.069 GiB / 1.5 GiB` (`71.26%`)
  - `twin-worker`: `138.7 MiB / 512 MiB` (`27.09%`)
  - `postgres`: `61.99 MiB / 1 GiB` (`6.05%`)
  - `redis`: `8.88 MiB / 256 MiB` (`3.47%`)
  - `frontend`: `25.28 MiB / 256 MiB` (`9.87%`)
- **HTTP Load (`infra/load-check.py --requests 40` against rebuilt `compose.prod.yaml` via Nginx):**
  - `/api/v1/ready` (`c=16`): `372.71 rps`, p50 `39.80 ms`, p95 `50.41 ms`, 40/40 `200`
  - `/api/v1/catalog/products?category=chairs&size=16` (`c=16`): `140.26 rps`, p50 `108.52 ms`, p95 `117.08 ms`, 40/40 `200`
  - `/api/v1/intelligence/status` (`c=16`): `315.68 rps`, p50 `49.09 ms`, p95 `56.82 ms`, 40/40 `200`
- **Frontend Vite Bundle (`npm run build`):**
  - Entry chunk `index-*.js`: `288.31 kB` (`91.10 kB` gzip)
  - CSS: `25.69 kB` (`5.42 kB` gzip)
  - 13 lazy-loaded route chunks: `3.46 kB`–`21.17 kB` (`1.37 kB`–`6.29 kB` gzip)
