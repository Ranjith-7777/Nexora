# Phase 15 — Visual Audit & Design System Specification

> The visual style described here was replaced. See "UI redesign" in
> [PROGRESS.md](../PROGRESS.md).

Branch: `phase15-ui-transformation` (branched from `main` / `v1.0.0` at `6455721`)

---

## 1. Visual Audit of v1.0.0

We launched a disposable v1.0.0 stack and inspected **25 desktop (`1440×900`) and mobile (`390×844`) views** across public, customer, seller, and administrator routes. Screenshots are archived in [docs/phase15-audit/](phase15-audit/).

### 1.1 Measured Baseline Observations

| Screen | Viewport | `h1` Size & Font | Header Height | Nav Items | Overflow X | Key Visual / UX Findings |
| :--- | :---: | :--- | :---: | :---: | :---: | :--- |
| `/` (`ShopHome`) | `1440×900` | `86.4px` `ui-serif` | `77px` | 5 | No | Warm beige/forest palette; domain tiles use flat sage/sand fills with serif labels; hero search is clean. |
| `/` (`ShopHome`) | `390×844` | `48px` `ui-serif` | `109px` | 5 | No | Header wraps onto 2 rows. |
| `/shop` (`CataloguePage`) | `1440×900` | `60px` `ui-serif` | `77px` | 5 | No | Missing-image PC products show a generic 3-line box icon + `"Photo unavailable"`; sidebar filter card sits on `#f5f4ee`. |
| `/discover` (`IntelligencePage`) | `1440×900` | `60px` `ui-serif` | `77px` | 5 | No | Form occupies only the left ~48% of the `1440px` canvas, leaving large empty whitespace on the right before results load. |
| `/missions/:id` (`MissionDetailPage`) | `1440×900` | `60px` `ui-serif` | `77px` | 9 | No | Top nav mixes underlined `.text-link` (`Dashboard`, `Account`) with un-underlined `.header-link` (`Shop`, `Discover`); sub-nav has 5 plain underlined links; Budget dashboard is a bare text list without utilization visuals. |
| `/missions/:id` (`MissionDetailPage`) | `390×844` | `48px` `ui-serif` | **`181px`** | 9 | No | **Critical mobile issue:** Top header wraps to 3 rows (`181px`) + 3-row sub-nav pushes `h1` (`48px`) nearly halfway down the mobile screen. |
| `/missions/:id/twin` (`TwinPage`) | `1440×900` | `60px` `ui-serif` | `77px` | 9 | No | `<select>` dropdowns span full `1440px` width; queue status is unstyled text (`synchronized · 0 queued events · 0 failed`). |
| `/seller/marketplace` (`SellerMarket`) | `1440×900` | `48px` `ui-serif` | `77px` | 7 | No | `h1` shrinks inconsistently (`48px` vs `60px` on customer pages); two tall forms compete side-by-side with no tab/drawer separation. |
| `/admin/catalog` (`AdminCatalogue`) | `1440×900` | `48px` `ui-serif` | `77px` | 7 | No | `h1` is `48px` vs `60px` on `/admin/seller-applications`; KPI cards use serif numerals on sage background with low visual hierarchy. |

### 1.2 Baseline Audit Screenshots

| Home (`1440×900`) | Catalogue (`1440×900`) |
| :---: | :---: |
| ![Home desktop](phase15-audit/01-home-desktop.png) | ![Shop desktop](phase15-audit/02-shop-desktop.png) |

| AI Discovery (`1440×900`) | Mission Control (`1440×900`) |
| :---: | :---: |
| ![Discover desktop](phase15-audit/05-discover-desktop.png) | ![Mission detail desktop](phase15-audit/10-mission-detail-desktop.png) |

| Mission Control Mobile (`390×844`) | Digital Twin (`1440×900`) |
| :---: | :---: |
| ![Mission detail mobile](phase15-audit/10b-mission-detail-mobile.png) | ![Twin desktop](phase15-audit/11-mission-twin-desktop.png) |

| Seller Marketplace (`1440×900`) | Admin Catalogue (`1440×900`) |
| :---: | :---: |
| ![Seller marketplace desktop](phase15-audit/18-seller-marketplace-desktop.png) | ![Admin catalog desktop](phase15-audit/22-admin-catalog-desktop.png) |

### 1.3 Summary of Defects Identified
1. **Inconsistent Type Scale & Font Pairing:** `ui-serif` (Georgia) is applied to all headings, KPIs, and domain tiles, with `h1` jumping unpredictably between `48px`, `60px`, and `86.4px`. Prices and budget tables lack `tabular-nums`.
2. **Mobile Navigation Overflow (Height):** 9 authenticated nav links + 5 mission sub-links consume ~300px of vertical space on `390×844` mobile.
3. **Mixed Link & Button Affordances:** Header navigation mixes underlined `.text-link` and plain `.header-link`; primary/secondary pills vary in padding and visual weight.
4. **Under-utilized Wide Layouts & Form Fatigue:** `/discover` leaves 50%+ empty horizontal space; `/missions/:id/twin` stretches `<select>` inputs to `1440px`; `/seller/marketplace` stacks two long forms simultaneously.
5. **Missing Visual Hierarchy for Telemetry & Financial Data:** Budgets, twin revisions, contract dry-run evidence, and admin metrics are rendered as plain text lists rather than structured summary strips, utilization bars, and comparison tables.
6. **Weak Loading & Placeholder States:** Missing-photo PC parts use a generic document icon; route transitions and remote fetches show plain `"Loading..."` text instead of subtle skeletons.

---

## 2. Proposed Brand Identity & Design System

Nexora's visual identity shifts from warm beige/forest-serif to a **crisp, architectural neutral canvas with a restrained Indigo accent**—matching precision engineering (PC hardware) and contemporary interior design (furnishings).

### 2.1 Color Tokens

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--nx-bg-canvas` | `#F8FAFC` | Application background (`Slate-50`) |
| `--nx-bg-surface` | `#FFFFFF` | Cards, panels, tables, modals, top bar |
| `--nx-bg-subtle` | `#F1F5F9` | Inset sections, table headers, placeholder frames (`Slate-100`) |
| `--nx-border` | `#E2E8F0` | 1px structural borders (`Slate-200`) |
| `--nx-border-strong` | `#CBD5E1` | Input borders, hover dividers (`Slate-300`) |
| `--nx-text-primary` | `#0F172A` | Headings, primary copy (`Slate-900`, >15:1 contrast on white) |
| `--nx-text-secondary` | `#475569` | Descriptions, metadata, labels (`Slate-600`, >7:1 contrast) |
| `--nx-text-muted` | `#64748B` | Captions, timestamps (`Slate-500`, >4.6:1 contrast) |
| `--nx-accent` | `#4F46E5` | Primary CTAs, active nav, focus rings (`Indigo-600`) |
| `--nx-accent-hover` | `#4338CA` | Primary CTA hover (`Indigo-700`) |
| `--nx-accent-soft` | `#EEF2FF` | Active pill/tab tint, selected row highlight (`Indigo-50`) |
| `--nx-success` / `soft` | `#059669` / `#ECFDF5` | Compatible, approved, in-stock, fulfilled states |
| `--nx-warning` / `soft` | `#D97706` / `#FFFBEB` | Pending, awaiting approval, stock risk, unknown spec |
| `--nx-danger` / `soft` | `#DC2626` / `#FEF2F2` | Incompatible, declined, failed, revoked states |
| `--nx-info` / `soft` | `#0284C7` / `#F0F9FF` | Synchronized twin, dry-run pass, informational banners |

*Zero heavy gradients, zero glassmorphism blur, zero decorative badges.*

### 2.2 Typography

- **Primary Sans:** `"Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif` (clean geometric sans, loaded with `font-display: swap` + instant system fallback).
- **Technical Mono:** `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace` for SKUs, IDs, socket/PCIe specs, and request/version numbers.
- **Scale (consistent across all routes):**
  - `Display Hero` (Home only): `clamp(2.25rem, 4vw, 3.25rem)` / `700` / `-0.03em`
  - `Page H1` (all workspace & storefront pages): `clamp(1.75rem, 2.5vw, 2.25rem)` / `700` / `-0.025em`
  - `Section H2`: `1.25rem` (`20px`) / `600` / `-0.015em`
  - `Card H3`: `1rem` (`16px`) / `600`
  - `Body`: `0.9375rem` (`15px`) / `400` / `line-height: 1.55`
  - `Caption / Label`: `0.8125rem` (`13px`) / `500`
  - **Numeric Rule:** All prices (`₹`), budgets, counts, and latency/stock metrics use `font-variant-numeric: tabular-nums`.

### 2.3 Reusable Component System

- **Buttons:** `40px` (`min-h-10`) height, `8px` (`rounded-lg`) radius (replacing oversized pills), `14px` semibold text:
  - `.nx-btn-primary` (Indigo `#4F46E5` fill, white text)
  - `.nx-btn-secondary` (White fill, `#CBD5E1` border, `#0F172A` text)
  - `.nx-btn-ghost` (Transparent, `#475569` text, `#F1F5F9` hover)
  - `.nx-btn-danger` (`#DC2626` border/text or solid on destructive confirm)
- **Forms & Inputs:** Unified `40px` height, `8px` radius, `1px` `#CBD5E1` border, `2px` `#4F46E5` focus ring, consistent label (`13px` semibold `#334155`) + optional helper text + inline error.
- **Cards & Panels:** White `#FFFFFF` surface, `1px solid #E2E8F0`, `12px` (`rounded-xl`) radius, `20px–24px` padding, subtle shadow `0 1px 2px rgba(15, 23, 42, 0.04)`.
- **Tables:** Crisp `1px` row dividers, `#F8FAFC` sticky header, `13px` uppercase-muted column headers, tabular numerals, responsive horizontal wrapper or stacked mobile cards.
- **Navigation Shell:**
  - **Desktop (`>= 1024px`):** Single-row `64px` sticky top bar (`bg-white/95 border-b border-slate-200`). Left: Brand mark + primary storefront links (`Shop`, `Discover`, `Bundles`/`Builder`). Right: `Cart` + Role workspace dropdown/links + `Account` + `Sign out`. Active route highlighted with `text-indigo-600 bg-indigo-50 rounded-lg`.
  - **Mobile (`< 1024px`):** Compact `60px` top bar with Brand, `Cart` icon/count, and accessible **Menu Drawer** toggle (`aria-expanded`, `aria-controls`, `Escape` to close)—reducing mobile header height from `181px` to `60px`.
- **Notifications, Dialogs, Loading & Empty States:**
  - Inline `<Feedback />` banners with semantic left border + icon (`role="status"` / `role="alert"`).
  - Lightweight `<ConfirmDialog />` for destructive actions (cancel mission, revoke contract, archive product).
  - `<SkeletonBlock />` pulse placeholders (respecting `prefers-reduced-motion`) and `<EmptyState />` (subtle outline icon, concise explanation, primary action).

---

## 3. Screen-by-Screen Redesign Plan

1. **Marketplace (`/` Home, `/shop` Catalogue, `/shop/:slug` Product Detail):**
   - **Home:** Clean 2-column hero with realistic photography, unified domain entry cards (PC Hardware / Room Furnishings) with category quick-links, and 4-column featured product grid.
   - **Catalogue:** Collapsible left filter rail on desktop (`260px`) and slide-over filter drawer on mobile; 4:3 product cards with subtle category-specific vector silhouettes (CPU, GPU, Motherboard, Chair, Lamp, etc.) for SKUs without photos instead of a generic document icon; clear price + stock indicator.
   - **Product Detail:** 2-column gallery + buybox; structured specification table (`tabular-nums`), seller offer comparison table with delivery days & stock badges, and compatibility dependency preview.
2. **AI Discovery (`/discover`):**
   - Split **2-column workspace** (`380px` left query/constraint panel + right live results & explainability panel) so the `1440px` canvas is immediately productive.
   - Clean segmented tabs (`Natural Language`, `Visual & Text`, `Room Scene`); result cards display semantic/visual match bars, inferred category pill, and hard-filter compliance badge.
3. **Bundle Planner (`/bundles` & `/builder/pc`, `/builder/room`):**
   - Step-guided left constraint/slot builder + right ranked bundle comparison cards showing cost breakdown, vendor count, max delivery days, compatibility status, and objective trade-off bars.
4. **Shopping Mission Control (`/missions`, `/missions/:id`):**
   - Persistent horizontal **Mission Sub-Nav** (`Overview`, `Time Machine`, `Digital Twin`, `Recovery`, `Contracts`, `Sourcing`) styled as clean underline tabs (scrollable on mobile without wrapping into 3 lines).
   - **Budget Dashboard:** Interactive segmented **Budget Utilization Bar** (Authorized vs. Confirmed + Reserved + Estimated + Remaining) + compact 2×3 KPI strip.
   - **Mission Plan & Requirements:** Structured requirement status cards (`Pending` / `Approved` / `Fulfilled`) + clear action hierarchy.
5. **Shopping Digital Twin (`/missions/:id/twin`):**
   - Compact header status strip (`Synchronized` / `Queued` / `Failed` pill + action button).
   - Side-by-side **Revision & Diff Controls** (`max-w-md` selects instead of full-width) + interactive **PC Power/Clearance Gauge** or **Room Footprint Summary** + structured observation timeline.
6. **Time Machine (`/missions/:id/history`):**
   - Clean chronological **Event & Revision Timeline** on the left + **Version Comparison Delta Table** (cost, delivery, seller, compatibility changes highlighted cleanly) on the right.
7. **Self-Healing Recovery (`/missions/:id/recovery`):**
   - Disruption alert banner explaining the stock/price/delay trigger, side-by-side **Current vs. Proposed Replacement** comparison card, and explicit budget-impact confirmation.
8. **Programmable Contracts (`/missions/:id/contracts`):**
   - 2-column layout: left contract builder with modular rule cards; right contract version cards with status pill, dry-run pass/block checklist, and clear disabled-state guidance when the mission is not yet `APPROVED`.
9. **Reverse Marketplace (`/missions/:id/sourcing`, `/seller/sourcing`):**
   - Structured buyer request cards, bid comparison table, per-composition checkout card with isolated delivery address selector + `/account` guidance, and clear attempt/compensation history.
10. **Seller Dashboard (`/seller/marketplace`, `/seller/inventory`, `/seller/orders`):**
    - Consistent `Page H1`, clean KPI strip (`Products`, `Active Listings`, `Open Orders`), tabbed/segmented workspace (`Listings & Stock`, `Submit Product`, `Add Listing`) instead of two competing giant forms, and high-density inventory/order tables.
11. **Admin Dashboard (`/admin/catalog`, `/admin/seller-applications`):**
    - Consistent `Page H1`, crisp 5-metric overview bar, intelligence index status card with inline action, and structured review queue tables with approve/reject/archive actions.

---

## 4. Motion, Accessibility & Engineering Compatibility

- **Purposeful Motion:** `150ms–200ms` `cubic-bezier(0.16, 1, 0.3, 1)` for drawer open/close, tab indicator transitions, and subtle card border/shadow hover (`translateY(-1px)`). All animations disabled under `@media (prefers-reduced-motion: reduce)`.
- **Accessibility:** WCAG AA contrast across all text/controls, `2px` Indigo `:focus-visible` ring, semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`), preserved `<label>` associations and `aria-label` attributes.
- **Playwright Selector Preservation:** Every existing `getByRole`, `getByLabel`, `getByText`, and heading/button label exercised by `frontend/e2e/*.spec.ts` will be preserved verbatim (or verified against the full Playwright suite at every checkpoint).

---

## 5. Implementation Checkpoints

- **Checkpoint 15.2 — Design System Foundation & App Shell:** Update `index.html`, `styles.css` (tokens, typography, buttons, forms, cards, tables), `forms.tsx` (`Page`, `Field`, `Feedback`, `Skeleton`, `EmptyState`), and `App.tsx` (single-row desktop header + compact mobile drawer + mission sub-nav).
- **Checkpoint 15.3 — Customer Storefront & AI Discovery:** Transform `CatalogPages.tsx` (Home, Catalogue, Product Detail with category SVG silhouettes) and `IntelligencePage.tsx` (2-column split workspace + match bars).
- **Checkpoint 15.4 — Autonomous Mission Suite & Data Visualizations:** Transform `BundlePage.tsx`, `CompatibilityPages.tsx`, `MissionPages.tsx` (budget utilization bar), `TwinPage.tsx`, `MissionHistoryPage.tsx`, `RecoveryPage.tsx`, `ContractsPage.tsx`, and `SourcingPage.tsx`.
- **Checkpoint 15.5 — Seller, Admin, Account & Final Visual QA:** Transform `SellerMarket.tsx`, `MarketplacePages.tsx`, `OrderPages.tsx`, `AccountPage.tsx`, `AccessPages.tsx`; capture after-screenshots at `1440×900` and `390×844` and run full ESLint/Prettier/Vite + Ruff/Pytest + Playwright E2E verification.
