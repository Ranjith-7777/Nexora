# Nexora release record

Working notes for the marketplace release. Update this file with every batch of
work so another session can resume from it.

- **Branch:** `flat-landscape-ui` in the `Saireddy21072007/Nexora` fork, PR #1.
- **Vercel project:** `nexora`, one deployment with the Vite frontend and the
  FastAPI backend (`vercel.json`). Production is <https://nexora-bice-phi.vercel.app>.
- **Operating mode:** demo. Products, sellers, stock, payments, refunds and
  shipments are simulated and labelled so. No real money or fulfilment.

## State on 30 December 2026

| Level | State |
| --- | --- |
| Implemented | Every route below, the retail features and the intelligence tools |
| Tested locally | All of it, on the production build and in the containers |
| Preview | Pages, routing and security headers. No database there |
| Production | The same version is live. **Everything that reads data answers "unavailable" until a database is connected** |

## Next action

1. **Owner:** accept the Neon terms for the free plan at
   <https://vercel.com/saireddyannem2007-gmailcoms-projects/~/integrations/accept-terms/neon?source=cli>.
2. Follow "Vercel" in the [deployment runbook](deployment-runbook.md): create
   the database, migrate, seed, redeploy.
3. Repeat the live check of the route list with data, and note it here.

## What was broken, and why

| Symptom | Evidence | Cause | Now |
| --- | --- | --- | --- |
| `/shop`, `/cart`: "Database configuration is unavailable" | `/api/v1/ready` 503, `/api/v1/health` 200 | The Vercel project has no database | The page explains the outage and offers a retry. Needs step 1 above |
| `/discover`: "Intelligence: unavailable" | The setting is unset | OpenCLIP does not run on Vercel | The page says so and hands over to the ordinary search |
| Footer "API online" beside a broken shop | It read only the liveness route | Liveness shown as readiness | Readiness has its own answer, and administrators have a health page |

## Routes

Checked on the production build at 360, 390 and 1440 pixels: opens from its
address and after a refresh, shows live data, one heading, no script error, no
sideways scroll, axe WCAG 2.2 AA with no finding. `e2e/routes.spec.ts` repeats
all but axe, and checks that the wrong role is refused. "Journey" names the
browser test that uses the page.

| Route | Role | Journey |
| --- | --- | --- |
| `/` | anyone | `routes` (reduced motion, keyboard), recorded story |
| `/shop`, `/shop/:slug`, `/pcs`, `/furniture`, `/compare`, `/saved` | anyone | `marketplace`, `shopping` |
| `/build`, `/fit` | anyone | recorded story, API tests |
| `/discover` | anyone | `intelligence` (AI off). With AI on: needs the models, see open items |
| `/dependency/:productId` | anyone | `compatibility` |
| `/cart` | anyone | `shopping` (guest cart kept after registering) |
| `/help`, `/help/:topic` | anyone | `routes` |
| `/register`, `/login`, `/forgot`, `/recover`, `/unauthorized`, `*` | anyone | `marketplace` (roles, session renewal) |
| `/dashboard`, `/account`, `/notifications` | signed in | `marketplace` |
| `/checkout`, `/orders`, `/orders/:orderId` | signed in | `marketplace` (declined, then paid), `shopping` (cancel, return, refund) |
| `/support`, `/support/:ticketId` | signed in | `shopping` |
| `/seller/onboarding` | customer, seller | `marketplace` |
| `/bundles` | customer | `bundles` |
| `/missions`, `/missions/new`, `/missions/:missionId` | customer | `missions` |
| `/missions/:missionId/history`, `/twin` | customer | `missions` |
| `/missions/:missionId/recovery` | customer | `recovery` |
| `/missions/:missionId/contracts` | customer | `contracts` |
| `/missions/:missionId/sourcing` | customer | `sourcing` |
| `/owned`, `/builder/pc`, `/builder/room`, `/harmony` | customer | `compatibility` |
| `/seller/marketplace`, `/seller/inventory`, `/seller/orders`, `/seller/orders/:orderId` | seller | `marketplace` |
| `/seller/sourcing` | seller | `sourcing` |
| `/seller/tickets`, `/seller/policy` | seller | `shopping` |
| `/seller/reports` | seller | `routes` |
| `/admin/seller-applications`, `/admin/catalog` | administrator | `marketplace` |
| `/admin/orders`, `/tickets`, `/categories`, `/recovery`, `/reviews`, `/promotions`, `/audit`, `/health` | administrator | `routes`, API tests |
| `/sellers/:sellerId` | anyone | API tests |

## Evidence

| Check | Result |
| --- | --- |
| Pytest on PostgreSQL | 101 passed, 1 skipped (real AI models) |
| Playwright, production build with the live headers | 22 passed, 1 skipped (real AI models) |
| Playwright, containers behind Nginx (`infra/test-marketplace.ps1`) | 21 passed, 1 skipped. Run before the test of a full outage was added |
| Ruff, ESLint, Prettier, TypeScript, Vite build | Pass |
| Compose files, all three | Valid |
| axe, 62 pages at two sizes | No finding |
| Layout shift, the same pages | Largest 0.06 (target 0.1) |
| Largest paint on a throttled phone (4× slower CPU, 1.6 Mbit/s, 150 ms) | Home 1.1 s, shop 2.4 s, product 2.3 s, furniture 2.3 s (target 2.5 s). Before the speed work: 3.5, 3.9, 3.3 and 4.9 s |
| Production, 30 December 2026, commit 1646016 | Home, shop, product, cart, discover, sign-in and help open at 1440 and 390 pixels with no script error. `/api/v1/health` 200, `/api/v1/ready` 503 (no database). Security headers present |
| Production load time, 80 loads of home and shop | All under 2.1 s |

Pictures in [release](release): before and after of the home page and the shop,
the product, setup and build pages, and a [recording of the home
story](release/home-story.webm).

## Open items

- **No database on Vercel.** See the next action.
- **AI search is off in production.** OpenCLIP needs a server with about 1.5 GB
  of memory. The test with the real models was rewritten for the new page and
  has not been run since. Run it with `NEXORA_E2E_INTELLIGENCE=1`.
- **Slow phones:** building the 3D scene still takes the main thread for about a
  second on the throttled phone. It starts after the page can be read and used.
- **Two slow loads in production.** In the minutes after the last deployment two
  of eight home page loads waited about 22 s for every script, after the HTML had
  arrived at once. It did not come back in 120 later loads. It looks like a
  dropped connection, which is not proven. Look again if visitors report it.
- **Stuck build.** One Vercel build hung while it downloaded the files. Cancel
  the deployment and deploy again; the site stays on the previous version.
- **CI** does not run on the fork until its owner enables GitHub Actions.
- Link previews on social sites use one general title and picture for all pages.

### Decisions only the owner can make before a commercial launch

- Business name, address, contact and the legal texts: terms, privacy, refunds
- GST registration and how tax is shown and invoiced
- A payment provider, a carrier, and an email or SMS provider. Without the last,
  password help goes through an administrator
- Real sellers, products and photographs in place of the demo set

## Rights to the material

- Product pictures in `demo/renders` and the story pictures are rendered from
  this repository's own 3D models (`frontend/tools`). The `demo/references`
  pictures and `marketplace-cover.jpg` were in the project before this release;
  see the [image audit](image-audit.md).
- Typeface: Anek Latin, SIL Open Font License 1.1. three.js, React, Vite and
  Tailwind: MIT.
- Nothing was copied from the reference site: no code, drawing or sound.
