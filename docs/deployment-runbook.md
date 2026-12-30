# Nexora Production Deployment Runbook

This runbook covers deploying, operating, backing up, troubleshooting, and rolling back Nexora using [compose.prod.yaml](../compose.prod.yaml).

---

## 1. Development vs. Production Configuration

| Setting / Aspect | Development (`compose.yaml`) | Production (`compose.prod.yaml`) |
| :--- | :--- | :--- |
| `NEXORA_ENVIRONMENT` | `development` | `production` |
| `NEXORA_PUBLIC_ORIGIN` | `http://127.0.0.1:5173` | `https://your-domain.example` (HTTPS required; enables `Secure` cookies & HSTS) |
| Exposed host ports | `frontend` (`127.0.0.1:5173`), `backend` (`127.0.0.1:8000`) | Only `frontend` (`${NEXORA_BIND_HOST:-127.0.0.1}:${NEXORA_HTTP_PORT:-80}:80`) |
| Network topology | Default bridge | Split `edge` (frontend ↔ backend) and `internal: true` (DB, Redis, workers, backend) |
| Restart & log rotation | Default | `restart: unless-stopped`, `json-file` (`max-size: 10m`, `max-file: 5`) |
| Metrics endpoint | Optional (`ADMIN` cookie) | Required `NEXORA_METRICS_TOKEN` or `ADMIN` session on `GET /api/v1/metrics` |
| Intelligence worker | Run manually via CLI | Managed `intelligence-worker` service with heartbeat healthcheck |

> **Important:** `NEXORA_ENVIRONMENT=production` enforces HTTPS `NEXORA_PUBLIC_ORIGIN` and valid database credentials at startup (`Settings.validate_connection_settings`). Terminating TLS at a reverse proxy or load balancer in front of `frontend` (passing `X-Forwarded-Proto: https`) is required so Nginx emits `Strict-Transport-Security` and FastAPI issues `Secure` auth cookies.

---

## 2. Memory & Resource Sizing

- **OpenCLIP (`ViT-B-32-quickgelu`) footprint:** Each Python process that loads OpenCLIP consumes **~1.0–1.3 GB RSS** on CPU (`1026–1303 MB` measured locally).
- In `compose.prod.yaml`, both `backend` (query encoding) and `intelligence-worker` (catalogue indexing) load OpenCLIP independently when `NEXORA_INTELLIGENCE_ENABLED=true`, and each is capped at `1536M` RAM (`2.00` CPUs).
- Recommended host capacity with intelligence enabled: **≥ 6 GB RAM** (`backend` 1.5 GB + `intelligence-worker` 1.5 GB + `postgres` 1 GB + `twin-worker` 0.5 GB + `redis` 0.25 GB + `frontend` 0.25 GB + OS headroom).
- If deploying without semantic search (`NEXORA_INTELLIGENCE_ENABLED=false`), `backend` RSS stays ~80–120 MB and `intelligence-worker` exits cleanly.

---

## 3. Startup & Migration Ordering

1. Copy `.env.example` to `.env`. The example is set up for local development, so change `NEXORA_ENVIRONMENT` to `production`, populate unique secrets (`POSTGRES_PASSWORD`, `NEXORA_METRICS_TOKEN`) and set `NEXORA_PUBLIC_ORIGIN=https://...`.
2. Validate the Compose configuration:
   ```bash
   docker compose -f compose.prod.yaml config --quiet
   ```
3. Build and start the stack (`migrate` runs `alembic upgrade head` before `backend`, `twin-worker`, and `intelligence-worker` start):
   ```bash
   docker compose -f compose.prod.yaml build migrate frontend
   docker compose -f compose.prod.yaml up -d
   ```
4. Seed initial marketplace or admin accounts if bootstrapping an empty database:
   ```bash
   docker compose -f compose.prod.yaml exec backend python -m nexora.identity.cli seed-marketplace
   ```

---

## 4. Health Checks & Observability

- **Liveness:** `GET /api/v1/health` → `200 {"status":"ok","service":"nexora-api"}`.
- **Readiness:** `GET /api/v1/ready` → verifies PostgreSQL schema (`roles` table) and `REDIS PING` (when `NEXORA_REDIS_URL` is set); returns `503` if either is unavailable.
- **Prometheus Metrics:** `GET /api/v1/metrics` (requires `Authorization: Bearer <NEXORA_METRICS_TOKEN>`, `X-Metrics-Token: <NEXORA_METRICS_TOKEN>`, or an `ADMIN` session cookie).
  - Exposes: `nexora_http_requests_total`, `nexora_http_requests_failed_total`, `nexora_http_request_duration_ms_*`, `nexora_twin_jobs`, `nexora_twin_job_retries_total`, `nexora_intelligence_embeddings`, `nexora_intelligence_reindex_pending`, `nexora_orders_total`, `nexora_checkout_operations_total`.
  - Labels use route templates (`/api/v1/catalog/products`) and status classes (`2xx`/`4xx`/`5xx`)—never raw IDs, tokens, or PII.
- **Structured JSON Logs & Correlation IDs:** Every API request accepts a valid `X-Request-ID` (`[A-Za-z0-9_-]{8,64}`) or generates a UUID, binds it to `request_id` in JSON logs, and returns `X-Request-ID` on the response.

---

## 5. Worker Operations

- **`twin-worker` (`python -m nexora.twins.worker`):**
  - Processes `twin_jobs` (`SELECT ... FOR UPDATE SKIP LOCKED`), executes contract evaluations, prunes expired/revoked `auth_sessions` and old `done` jobs, and updates `/tmp/nexora-twin-heartbeat`.
  - Handles `SIGTERM`/`SIGINT` gracefully, finishing the in-flight batch before exiting.
- **`intelligence-worker` (`python -m nexora.intelligence.worker`):**
  - Consumes `intelligence_index_requests`, encodes approved products into `product_embeddings`, and updates `/tmp/nexora-index-heartbeat`.
  - Trigger an on-demand reindex via `POST /api/v1/admin/intelligence/reindex` (admin session).

---

## 6. Backup & Restore

- **PostgreSQL backup:**
  ```bash
  docker compose -f compose.prod.yaml exec -T postgres \
    pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > nexora-backup-$(date +%F).dump
  ```
- **PostgreSQL restore (to a clean database):**
  ```bash
  docker compose -f compose.prod.yaml stop backend twin-worker intelligence-worker
  docker compose -f compose.prod.yaml exec -T postgres \
    pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists < nexora-backup.dump
  docker compose -f compose.prod.yaml up -d
  ```
- **Redis:** Enabled with `--appendonly yes` on `redis_data`. Because Redis only stores sliding-window rate-limit counters (falling back fail-closed to in-process LRU throttling if unavailable), no critical business state is lost if Redis is restarted.

---

## 7. Troubleshooting & Rollback

- **Check service health and logs:**
  ```bash
  docker compose -f compose.prod.yaml ps
  docker compose -f compose.prod.yaml logs --tail=100 backend twin-worker intelligence-worker migrate
  ```
- **Migration failure on startup:** `backend` and workers will not start if `migrate` exits non-zero. Inspect `migrate` logs, fix or restore DB backup, and re-run `docker compose -f compose.prod.yaml up -d`.
- **Rollback:**
  1. Stop application services (`backend`, `twin-worker`, `intelligence-worker`, `frontend`).
  2. If the release included a schema migration, downgrade on the target DB only after verifying backup:
     ```bash
     docker compose -f compose.prod.yaml run --rm migrate alembic downgrade <previous_revision>
     ```
  3. Check out the previous Git tag/commit, rebuild `migrate` and `frontend`, and run `docker compose -f compose.prod.yaml up -d`.

---

## 8. Vercel (the demo deployment)

`vercel.json` runs the Vite frontend and the FastAPI backend as two services of
one project. `/` is served from `index.html` and every other address from
`app.html`; `frontend/tools/prerender.mjs` writes both after the Vite build.
`NEXORA_INLINE_TWIN_WORKER=true` runs the twin jobs inside requests, because
there is no separate worker.

1. Connect a PostgreSQL database with pgvector. With Neon, accept its terms in
   the Vercel dashboard first:
   ```bash
   vercel integration add neon --name nexora-db --billing-plan free_v3 --meta region=sin1 --meta auth=false --no-env-pull -e production
   ```
2. Set `NEXORA_DATABASE_URL` for production, starting with
   `postgresql+psycopg://`. Keep the value out of the repository, logs and chat.
3. From a machine with that variable set, migrate and fill the demo shop. The
   seed command only runs in development mode, so set that for this process
   alone:
   ```bash
   alembic -c backend/alembic.ini upgrade head
   NEXORA_ENVIRONMENT=development python -m nexora.identity.cli seed-marketplace
   python -m nexora.identity.cli create-admin <email> --name "<name>"
   ```
4. `vercel deploy`, check the preview, then `vercel deploy --prod`. Check
   `/api/v1/ready` and the shop in a clean browser.

**Rollback:** `vercel rollback <deployment>` puts an earlier deployment back at
once. Migrations only add to the schema, so the earlier version keeps working
on the newer database.
