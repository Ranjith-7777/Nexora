# Nexora release progress

Working notes for the marketplace completion. Update this file with every batch
of work so another session can resume from it.

- **Branch:** `flat-landscape-ui` in the `Saireddy21072007/Nexora` fork, PR #1.
- **Vercel project:** `nexora`, one deployment with the Vite frontend and the
  FastAPI backend (`vercel.json`). Production is <https://nexora-bice-phi.vercel.app>.
- **Operating mode:** demo. Sellers, stock, payments, refunds and shipments are
  simulated. No real money or fulfilment.

## Baseline failure and cause

| Symptom on 30 December 2026 | Evidence | Cause |
| --- | --- | --- |
| `/shop`, `/cart`: "Database configuration is unavailable" | `GET /api/v1/ready` returns 503, `GET /api/v1/health` returns 200 | The Vercel project has no database variable. The API process runs, nothing is behind it. |
| `/discover`: "Intelligence: unavailable" | `NEXORA_INTELLIGENCE_ENABLED` unset | OpenCLIP is not installed on Vercel. Ordinary search has to carry this case. |
| Footer "API online" beside a broken shop | Footer read only the liveness route | Liveness was shown as if it were readiness. |

## Next action

See "Open items" at the end.
