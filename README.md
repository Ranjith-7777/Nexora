# Nexora

Nexora is an intent-driven multi-vendor marketplace for PC/workstation
building and interior room furnishing. It combines a conventional
multi-vendor commerce core with multimodal OpenCLIP/pgvector retrieval,
compatibility & dependency graphs, OR-Tools CP-SAT bundle optimization,
Shopping Mission Control & Time Machine, a transactional Digital Twin,
self-healing recovery, programmable shopping contracts, and reverse
marketplace sourcing.

For production deployment, observability, and operations, see
[the deployment runbook](docs/deployment-runbook.md) and `compose.prod.yaml`.

## Run on Windows with Docker Desktop

Start Docker Desktop in Linux-container mode. In PowerShell, from the project
root, create the local environment file if it does not already exist.

```powershell
Copy-Item .env.example .env
```

Fill in `POSTGRES_PASSWORD` and `RABBITMQ_DEFAULT_PASS` in `.env` with
distinct local passwords. Compose validates that both are set. Keep the file
local. An existing PostgreSQL or RabbitMQ volume retains the credentials
from its first initialization.

```powershell
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps -a
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health
Invoke-RestMethod http://127.0.0.1:8000/api/v1/ready
docker compose exec backend python -m nexora.identity.cli seed-marketplace
```

Open [Nexora](http://127.0.0.1:5173/) to browse the catalogue, register, and
place a simulated order. The development seed creates 100 PC and 108
furnishing products, 5 synthetic sellers, and 312 listings with varied price,
stock, and delivery. Running it again keeps current listing prices and stock.
Use the configured origin exactly. The default is `http://127.0.0.1:5173`.
Explore the [OpenAPI docs](http://127.0.0.1:8000/docs). Compose's `migrate`
job applies Alembic revisions in the existing database, then exits with code
0. Use `docker compose logs migrate` to diagnose migration failures and
`docker compose down` to stop the stack while retaining its named volumes.

## Seller onboarding

Customers apply from their dashboard. An administrator reviews pending
applications and approves them from the admin dashboard. Approved sellers can
submit products, manage photos, offer canonical variants, update stock, and
ship or cancel their own orders. Admins review product submissions before
products appear in customer discovery.

Create a new administrator with the interactive CLI using an email that
has no existing Nexora account. Enter a unique password when prompted.

```powershell
docker compose exec backend python -m nexora.identity.cli create-admin admin@example.com --name "Local operator"
```

Access and refresh tokens use HttpOnly cookies. Unsafe API requests, including
sign-in and refresh, require the configured Origin and
`X-Nexora-Request: 1`. Set the public HTTPS origin with
`NEXORA_PUBLIC_ORIGIN` for production. See
[session handling and deployment requirements](docs/adr/0002-server-side-sessions.md).

## Run without Docker

Use Python 3.12 and Node.js 22.13+ or 24.x. For database-backed requests
outside Compose, set `NEXORA_DATABASE_URL` to a reachable
`postgresql+psycopg://` development database before running Alembic and the API.
Liveness works independently of the backing services.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e './backend[dev]'
.\.venv\Scripts\alembic.exe -c backend/alembic.ini upgrade head
.\.venv\Scripts\python.exe -m uvicorn nexora.main:create_app --factory --reload --reload-dir backend
```

In a second terminal from the project root, run the frontend.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

The API reads its process environment. The root `.env` supplies Compose
settings.

## Checks

Run these from the project root, using the Python virtual environment
created above. The backend script starts disposable PostgreSQL and cleans up
its own container. Direct Pytest runs without `NEXORA_TEST_DATABASE_URL`
skip PostgreSQL tests.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File infra/test-backend.ps1
.\.venv\Scripts\python.exe -m ruff check backend
.\.venv\Scripts\python.exe -m ruff format --check backend
Push-Location frontend
npm.cmd ci
npm.cmd run lint
npm.cmd run format:check
npm.cmd run build
Pop-Location
docker compose build migrate frontend
powershell -NoProfile -ExecutionPolicy Bypass -File infra/test-marketplace.ps1
```

## Project layout

```text
backend/
  nexora/            FastAPI, identity, catalog and commerce models, DB sessions
  migrations/       Alembic revisions
  tests/            API and PostgreSQL integration tests
frontend/           React and TypeScript routes, Vite, and Nginx
workers/            Celery entry point and packaging plan
infra/              PostgreSQL bootstrap and disposable test runner
docs/
  architecture.md   Product scope, boundaries, data flow and roadmap
  database.md       ER diagram and relational design
  adr/              Architecture decision records
compose.yaml        Local services and one-shot migration job
```

The Playwright script requires Microsoft Edge and launches separate
application containers and disposable PostgreSQL.

## Phase 4 discovery

Open [Discover](http://127.0.0.1:5173/discover) for natural-language,
reference-photo and scene discovery. The default Compose stack preserves
conventional search. Enable local CPU inference with:

```powershell
docker compose -f compose.yaml -f compose.intelligence.yaml up --build -d --wait
docker compose exec -T backend python -m nexora.intelligence.cli index
```

The first run downloads real pretrained weights to the ignored
`.model-cache` directory. Use the [intelligence guide](docs/intelligence.md)
for model choices, API contracts, indexing and benchmark commands, and the
[image audit](docs/image-audit.md) for the initial catalogue coverage.

## Phase 5 compatibility

Sign in as a customer and open [My Owned Products](http://127.0.0.1:5173/owned)
to register components or furniture, then create a PC or room configuration.
The workspace validates the saved selection, compares visual harmony, and
previews changes and stocked replacements. Product pages expose the public
dependency graph. See the [compatibility guide](docs/compatibility.md) for the
API, input conventions and supported checks.

## Phase 6 bundle planner

Open [Bundle Planner](http://127.0.0.1:5173/bundles) to compare verified PC and
room bundles under budget, availability, delivery, seller, and compatibility
constraints. It can include products you already own. See the
[planner guide and benchmark](docs/bundles.md).

## Phase 7 Shopping Mission Control

Open [Shopping Missions](http://127.0.0.1:5173/missions) to turn a goal into a
versioned plan. Review and explicitly approve the bundle before simulated
checkout. The mission tracks requirements, orders, budget, and events. See
the [mission guide](docs/missions.md).

## Phase 8 Shopping Time Machine

Open a mission and select **Shopping Time Machine** to replay a saved event,
compare bundle decisions, or restore earlier requirements to a new draft.
See the [history and explanations guide](docs/time-machine.md).

## Phase 9–10 shopping twin and recovery

Open a mission and follow **Shopping Digital Twin** to observe actual
marketplace and fulfillment changes. Review recovery proposals to compare
compatible outstanding replacements and explicitly approve and apply
simulated recovery. See [digital twin](docs/digital-twin.md) and
[recovery](docs/recovery.md).

## Phase 11 shopping contracts

Open **Shopping Contracts** from a mission to create a typed rule version,
simulate its conditions, explicitly authorize it for an approved bundle,
and review or revoke execution. See [contracts](docs/contracts.md).

## Phase 12 seller coordination

Publish an editable mission's requirements from **Seller requests**, invite
approved vendors, compare offers and explicitly accept a composed bundle.
Approved sellers submit quotes from **Buyer requests** in their marketplace.
The coordinated checkout records simulated attempts, independent seller
orders and compensating cancellation. See [sourcing](docs/sourcing.md).

See the [marketplace API](docs/marketplace-api.md), [catalogue model](docs/catalogue-model.md),
[inventory transaction notes](docs/inventory-transactions.md),
[Phase 15 UI/UX report](docs/phase15-final-report.md),
[progress record](PROGRESS.md), and [next-phase plans](PLANS.md).
Payments, delivery charges, and taxes in Phase 3 are simulated.
