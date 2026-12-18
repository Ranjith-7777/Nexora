# Phase 13 — Hardening Summary

Branch: `phase13-14-hardening`

## Checkpoints Completed

### Checkpoint 13.1 — Correctness, Transaction Safety, and UI Fixes (`91d13b1c2d2206b073cbdf100a6783a7e86528da`)
- Fixed Prettier formatting in `frontend/e2e/sourcing.spec.ts` and primary button styling in `frontend/src/SourcingPage.tsx`.
- Fixed lock-ordering risk in `sourcing.compensate()` so inventory/listing locks follow deterministic ID order consistent with checkout and mission workflows, with concurrent compensation/fulfillment regression tests.
- Fixed catalogue listing creation race and reduced redundant Digital Twin polling in `frontend/src/TwinPage.tsx`.

### Checkpoint 13.2 — Worker Reliability & Trigger Scoping (`620b201211c4a13244cd0276a6783a7e86528da`)
- Added Alembic migration `0011_worker_hardening.py` to scope PostgreSQL twin triggers to affected missions, index processed `twin_jobs`, and queue reindex signals via `intelligence_index_requests`.
- Moved catalogue embedding indexing out of the API process into standalone `python -m nexora.intelligence.worker` with heartbeat updates during long batches.
- Added graceful `SIGTERM`/`SIGINT` shutdown, structured JSON logging (`nexora/core/logging.py`), and bounded cleanup of processed `twin_jobs`.
- Reduced unnecessary polling in `frontend/src/RecoveryPage.tsx`.

### Checkpoint 13.3 — Security Hardening (`8b12b5b6376460b51dacd26666eb43d280b4f800`)
- Replaced process-local `LoginThrottle` with `LocalThrottle` (bounded LRU eviction eliminating global lockout DoS) and `DistributedThrottle` (atomic Redis Lua `INCR` + `EXPIRE`, failing closed to `LocalThrottle` on `RedisError`).
- Wired rate limits on login, registration (`20/60s`), token refresh (`30/60s`), intelligence endpoints (`30/60s`), and bundle optimization (`30/60s`).
- Hardened `frontend/nginx.conf` (`server_tokens off`, `X-Frame-Options: DENY`, `Permissions-Policy`, conditional `Strict-Transport-Security`, `proxy_hide_header X-Powered-By`, and `limit_req` zones).
- Added streaming request-body size limits (`json_byte_limit` 1 MB, multipart `image_byte_limit + 65_536`) in `nexora/main.py`.
- Added bounded `prune_sessions()` in `nexora/identity/service.py`, `prune-sessions` CLI, and periodic pruning in `nexora/twins/worker.py`.

### Checkpoint 13.4 — Performance Optimization & Retrieval Generalization (`45f0800daef78f2e7b53b9bfa466c4a75606e4a8`)
- Replaced synthetic boilerplate in `nexora/intelligence/text.py` and `nexora/catalog/demo.py` with grounded `CATEGORY_CONTEXT`.
- Replaced brittle hard-margin (`0.015`) `functional_intent` with multi-facet `PURPOSE_FACETS` and calibrated softmax `functional_probabilities()` (`temperature=0.025`).
- Added blind `HOLDOUT_INTENTS` (`holdout_text`) and `ndcg@5` in `nexora/intelligence/benchmark.py`; `independent_text`, `generalization_text`, and `holdout_text` Precision@5 reached `0.8947`, `0.9263`, and `0.8842` respectively with `0.0` hard-filter violations.
- Added Alembic migration `0012_retrieval_indexes.py` (`ix_product_embeddings_vector_hnsw` pgvector HNSW index and `ix_products_fts_gin` GIN index) and eliminated full-catalogue `product_views()` hydration in `retrieve()`.
- Optimized `OpenClipEncoder` cold start (`12005 ms` → `5270 ms`) and added background `prewarm()`.
- Enabled Nginx `gzip` + immutable `/assets/` caching and React `React.lazy` route splitting across 13 secondary routes.

### Checkpoint 13.5 — UI/UX Polish & CI/CD (`72ea8e4cee989fb6517ef4edb53bc959c414a9ca`)
- Added `.github/workflows/ci.yml` covering Ruff, Alembic checks, PostgreSQL-backed Pytest, ESLint/Prettier/TypeScript/Vite build, and Playwright Chromium smoke tests.
- Fixed seller listing filtering by `slot.category` in `SourcingPage.tsx` (`catalog/api.py`), isolated per-composition delivery addresses via `CompositionCard`, added empty-address guidance linking to `/account`, and added explicit `APPROVED` mission guidance for disabled contract authorization in `ContractsPage.tsx`.
- Expanded desktop and `390×844` mobile Playwright regression coverage in `e2e/sourcing.spec.ts` and `e2e/contracts.spec.ts`.
