# Layouts & Spacing — Favora Design System

## 1. Application Shell Geometry (Verified)

- **Left Sidebar (`aside.side`):**
  - Position: `fixed; top: 0; bottom: 0; left: 0; z-index: 30`
  - Width: `252px` (`--side-w`), collapses to `84px` (`--side-rail`) when `html.is-rail` is active.
  - Padding: `16px 14px 14px` (`16px 12px 14px` in rail mode), `gap: 10px`.
- **Main Column (`.main`):**
  - `margin-left: var(--side-w)` (`var(--side-rail)` when collapsed, `0` on `<=760px`).
  - Flex column with `min-height: 100vh`.
- **Sticky Top Header (`header.top`):**
  - `position: sticky; top: 0; z-index: 20; background: var(--bg)`. Gains `box-shadow: 0 1px 0 var(--line)` when `.is-stuck`.
  - Inner container `.top__in`: `max-width: 1520px`, `min-height: 68px` (`58px` on mobile), `padding: 0 28px`, `gap: 12px`.
  - Contains: Left `.crumbs` (`flex: 1`) + Right `.tools` (`topsearch`, `clockpill`, theme toggle `.ibtn`, notification `.ibtn` with `.ibtn__badge`, `+ New` `.btn--primary`).
- **Content Container (`main.content`):**
  - `max-width: 1520px` (`--max`), `margin: 0 auto`.
  - Padding: `6px 28px 48px` (Desktop) → `4px 18px 40px` (Tablet `<=999px`) → `0 14px calc(96px + env(safe-area-inset-bottom))` (Mobile `<=760px`).

## 2. Page Header & Grid System

- **Page Header (`.phead`):**
  - `display: flex; flex-wrap: wrap; align-items: flex-end; gap: 16px; margin: 8px 0 20px`.
  - Left `.phead__text` (`flex: 1 1 260px`) contains `<h1>` and optional `<p>` (`margin-top: 8px`).
  - Right `.phead__actions` (`gap: 8px`) holds secondary/primary page actions, segmented range switchers, or export buttons.
- **Grid Gap (`--gap`):** `16px` on desktop/tablet, `12px` at `<=760px`.
- **Standard Grid Primitives:**
  - `.kpis`: `repeat(4, minmax(0, 1fr))` → `2 cols` at `<=1279px` → horizontal snap-scroll `.kpis--scroll` (`72%`–`78%` tile width) at `<=760px`.
  - `.grid2`: `repeat(2, minmax(0, 1fr))` → `1 col` at `<=999px`.
  - `.grid3`: `repeat(3, minmax(0, 1fr))` → `2 cols` at `<=1279px` → `1 col` at `<=999px`.
  - **Asymmetric Dashboard Rows (Overview):**
    - `.ov-row--a`: `minmax(0, 1.55fr) minmax(0, 1fr)` (61% main chart / 39% live order feed).
    - `.ov-row--b`: `minmax(0, 1.2fr) minmax(0, 0.95fr) minmax(0, 1.1fr)` (Low stock / Gift season ring / Waiting on someone).
  - **Asymmetric Report Rows (Sales Report):**
    - `.rp-row`: `1.15fr 1fr` (Funnel / Shelf split).
    - `.rp-row--3`: `1fr 1.1fr 0.9fr` (Tile map / Purchase heatmap / In a sentence).
    - `.rp-row--wide`: `1.5fr 1fr` (Best sellers / Channels wide tables).

## 3. Card & Surface Anatomy

- **Standard Card (`.card`):** `border-radius: 18px`, `padding: 18px 20px 20px`, `box-shadow: inset 0 0 0 1px var(--line), var(--shadow)`.
- **Flush Card (`.card--flush`):** `padding: 0` (used for full-bleed tables; `.chead` inside gets `padding: 16px 20px 0`).
- **Recessed Well (`.card--well`):** `background: var(--card-2)`, `box-shadow: inset 0 0 0 1px var(--line)` (no drop shadow).
- **Card Header (`.chead`):** `display: flex; align-items: center; gap: 10px; min-height: 32px; margin-bottom: 14px`. Left `.chead__text` (`flex: 1`) + right legend, segmented toggle, or `.linkbtn`.

## 4. Radii & Shadows Summary

| Surface Tier | Border Radius | Elevation |
| --- | --- | --- |
| Small chips / badges / sub-items | `9px` (`--r-sm`) or `7px` (`.pill`) | Hairline `1px` inset or flat |
| Buttons / inputs / topbar pills | `11px` (`9px` for `--sm`, `13px` for `--lg`) | Hairline `1px` inset (`--line-2` for controls) |
| Sub-panels / stat boxes / tiles | `12px` (`--r-md`) / `14px` (`.pop`, `.rp-key`) | Hairline `1px` inset |
| Standard cards / KPIs / Finder | `18px` (`--r-lg`) | `inset 0 0 0 1px var(--line), var(--shadow)` |
| Modals / Drawers / Sign-In Card | `22px` (`--r-xl`) | `var(--shadow-lg), inset 0 0 0 1px var(--line)` |

