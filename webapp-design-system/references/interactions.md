# Interactions & UX Patterns — Favora Design System

All behaviors below distinguish **Verified Observations** from **Inferred Architectural Intent**.

## 1. Navigation & Workspace State (Verified)

- **Hash Routing (`#/...`):** Instant client-side route transitions without full page reloads. Clicking parent nav items (e.g., `Sales report`, `Orders`, `Products`, `Customers`, `Payments`, `Settings`, `Reviews`) highlights the active item with `.snav__pill` (`#262626` + `3px` `--hl` bar) and updates top breadcrumbs (`Hollin & Hive > Section > Subpage`).
- **Expandable Submenu:** `Sales report` includes an inline chevron toggle (`v` / rotated `180deg` `.is-open`) revealing indented sub-links (`Summary`, `Channels`, `Best sellers`, `Regions`).
- **Collapsible Sidebar Rail:** Clicking `[` or the collapse icon toggles `html.is-rail`, shrinking the sidebar from `252px` to `84px`, hiding labels/submenus/goal text, and turning badge counts into `8px` notification dots at top-right of icons.
- **Global Keyboard Shortcuts:**
  - `⌘K` or `/` opens the Command Palette (`.finder`) with instant search across orders, products, customers, and quick actions (`Restock`).
  - `N` opens the `+ New` creation menu.
  - `[` toggles sidebar rail mode.
  - `?` or account menu opens the Keyboard Shortcuts modal.

## 2. Live Operational Feedback (Verified)

- **Live Ticker & Clock:** Topbar `.clockpill` shows a breathing green dot (`.live` with `@keyframes breathe` `2s ease-in-out infinite`) beside live time/date. Order feed and badge counts update dynamically, triggering `.is-flash` (`--hl-text` → inherit), `.tick-up` (`--up`), or `.tick-down` (`--down`) over `1s`–`1.1s` using `--ease`.
- **Magnetic / Tactile Hover:** Cards and interactive table rows (`tr.is-click`, `.ov-feed__row`, `.menu__item`, `.notice`) shift to `var(--card-2)` on hover. Primary buttons deepen from `--accent` to `--accent-hi`.
- **Interactive Chart Brushing:**
  - Hovering vertical bars (`.bars__col`), area chart points (`.area__svg`), tilemap regions (`.tmap__tile`), or heatmap cells (`.heat__cell`) displays `.charttip` (`#1c1b1f` pill) anchored above the hovered datum.
  - On `Sales report > Summary`, clicking any of the 4 metric tiles (`.rp-key[aria-pressed="true"]`) dynamically switches the hero SVG area chart dataset and highlights the active card's border (`1.5px var(--ink)`) and sparkline (`--hl`).
  - On `Sales report > Regions`, clicking a tile on the 5×5 map highlights `.is-sel` and updates the right-hand region breakdown card.

## 3. Filtering, Forms & Overlays (Verified)

- **Instant Local Filtering:** Search inputs (`.inwrap`), filter chips (`.chip[aria-pressed]`), and channel `<select>` dropdowns filter rows/cards immediately with live item counts inside `.badge`.
- **Drawers vs. Modals:**
  - **Inspection uses right slide-over `.drawer`:** Clicking an order (`HH-25124`), product (`wf340`), or invoice (`INV-1111`) opens a floating right drawer (`480px`, `22px` radius) and updates the hash URL (`#/orders/all/HH-25124`) so detail views are deep-linkable.
  - **Creation / quick edits use centered `.modal`:** `+ New` actions and `Restock` open a centered modal (`500px` or `760px` wide) with backdrop scrim.
- **Form Validation & Toast Pattern:** Forms use `novalidate` and display non-blocking feedback via bottom-center `.toast` pills (`.toast.is-warn` on validation failure like empty Help submission) and `.input.is-bad` red inset rings.
- **Packing Bench Kanban:** Supports moving cards across *To pack*, *On the bench*, and *Gone today* via drag-and-drop or the inline `+` arrow button on each card.

## 4. Visual Hierarchy Principles (Observed)

1. **Summary → Action → Detail:** Every operational screen opens with `.phead` (title + 1-line summary + primary action), followed by a 4-up `.kpis` strip or `.tabs`, then the primary workspace table/grid/chart.
2. **Progressive Disclosure:** High-density metadata (order line items, postage breakdown, invoice VAT table, product 3-week history) stays inside slide-over drawers rather than bloating table rows.

