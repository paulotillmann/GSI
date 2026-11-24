# Component Inventory — Favora Design System

Every measurement below is verified against `index-DNibUuC1.css`, `report-B1-6UfOW.css`, and live `getComputedStyle` audits.

## 1. Buttons & Interactive Triggers

- **`.btn` (Default Secondary):** `height: 40px`, `padding: 0 16px`, `font-size: 13.5px`, `font-weight: 600`, `border-radius: 11px`, `gap: 8px`, `background: var(--card)`, `color: var(--ink)`, `box-shadow: inset 0 0 0 1px var(--line-2)`. Hover: `var(--card-2)`.
- **`.btn--primary`:** `background: var(--accent)` (`#111` light / `#f2f2f2` dark), `color: var(--accent-ink)`, `box-shadow: 0 8px 18px -10px var(--accent)`. Hover: `var(--accent-hi)`.
- **`.btn--dark`:** `background: var(--ink)`, `color: var(--bg)`.
- **`.btn--ghost`:** `background: transparent`, no inset border; hover `var(--card-2)`.
- **`.btn--danger`:** `color: var(--bad)` (`#b42318` light / `#ff7b6e` dark).
- **Sizes:** `.btn--sm` (`32px`, `0 12px`, `12.5px`, `radius: 9px`), `.btn--lg` (`50px`, `0 22px`, `15px`, `radius: 13px`), `.btn--block` (`width: 100%`).
- **Disabled:** `opacity: 0.45; cursor: not-allowed`.
- **Icon Buttons (`.ibtn`):** `40x40px` (`radius: 11px`), `.ibtn--sm` `32x32px` (`radius: 9px`), `.ibtn--flat` transparent until hover. Notification badge `.ibtn__badge` (`17px` min-width, `11px` bold, `box-shadow: 0 0 0 2px var(--card)`).
- **Text Link Button (`.linkbtn`):** `12.5px`, `font-weight: 600`, underlined with `text-decoration-color: var(--hl); text-underline-offset: 3px`.

## 2. Form Controls

- **Text Input / Select (`.input`, `.select`):** `height: 42px` (`.select--sm` `36px`), `padding: 0 13px`, `font-size: 14px`, `font-weight: 500`, `border-radius: 11px`, `background: var(--card)` (dark: `var(--card-2)`), `box-shadow: inset 0 0 0 1px var(--line-2)`.
- **Icon-Prefixed Input (`.inwrap`):** Left SVG (`18x18px`, `left: 12px`, `color: var(--muted)`), input `padding-left: 38px`.
- **Textarea (`.textarea`):** `min-height: 96px`, `padding: 11px 13px`, `line-height: 1.5`, `resize: vertical`.
- **Focus & Error States:**
  - Focus: `box-shadow: inset 0 0 0 1.5px var(--ink), 0 0 0 4px var(--hl-soft)`.
  - Invalid: `.input.is-bad` applies `box-shadow: inset 0 0 0 1.5px var(--bad)`; helper `.field small.bad` uses `color: var(--bad)`.
- **Toggle Switch (`.switch`):** `42x24px`, `radius: 99px`, track `var(--card-3)` with `1px` `--line-2` inset; thumb `18x18px` `#ffffff` at `top: 3px; left: 3px`. Checked `[aria-checked="true"]` fills `var(--accent)` and translates thumb `+18px`.
- **Checkbox (`.check`):** `20x20px`, `radius: 6px`, `1.5px` `--line-2` inset; checked fills `var(--accent)` with `14x14px` white check SVG.
- **Quantity Stepper (`.stepper`):** `background: var(--card-2)`, `radius: 10px`, `padding: 3px`, `gap: 2px`; `28x28px` buttons (`radius: 8px`, `.is-add` uses `--accent` / `--accent-ink`); `<output>` `min-width: 26px`, `font-weight: 700`.
- **Range Slider (`.slider`):** `height: 22px`, `6px` track (`var(--card-3)`), `--accent` fill, `18x18px` white circular thumb.

## 3. Navigation & Filtering

- **Sidebar Items (`.snav__item`):** `height: 38px` (`44px` in rail), `padding: 0 12px`, `gap: 12px`, `13.5px` semibold, `radius: 11px`. Active state displays `.snav__pill` (`#262626`) with a `3px` wide left vertical `--hl` (`#f0541a`) bar (`inset: 9px auto 9px 0`) and colors the active icon `--hl`.
- **Sidebar Sub-Items (`.snav__subs`):** Indented `margin: 2px 0 6px 22px; padding-left: 12px; border-left: 1px solid var(--side-line)`. Links `height: 30px`, `12.5px`, `radius: 9px`.
- **Page Tabs (`.tabs`):** `border-bottom: 1px solid var(--line)`, items `height: 42px`, `padding: 0 12px`, `13.5px` semibold, active sliding `2px` `--hl` bottom bar (`.tabs__line`).
- **Segmented Control (`.seg`):** `background: var(--card-2)`, `radius: 10px`, `padding: 3px`, `1px` `--line` inset. Buttons `height: 28px`, `padding: 0 11px`, `12.5px`, `radius: 8px`, floating `.seg__thumb` (`var(--card)` light / `var(--solid-2)` dark).
- **Filter Chips (`.chip`):** `height: 32px`, `padding: 0 12px`, `12.5px`, `radius: 9px`. Active `[aria-pressed="true"]`: `background: var(--accent)`, `color: var(--accent-ink)`. Optional inner `.badge` count.
- **Breadcrumbs (`.crumbs`):** `13.5px` semibold `--muted`, `gap: 8px`, `14x14px` chevron, final node `<b>` in `--ink`.

## 4. Data Display & Tables

- **KPI Tile (`.kpi`):** `min-height: 124px`, `padding: 16px 18px 14px`, `radius: 18px`, stepped neutral background (`--tile-1`..`--tile-4`). Grid/flex stack: icon+label (`12.5px`) → large metric (`22px` semibold) → bottom row with `.delta` pill (`11px` bold) + comparison label + optional `92x30px` `.spark`.
- **Tables (`.table`):** `width: 100%`, `font-size: 13.5px`. `th`: `12px` semibold `--muted`, `padding: 10px 14px`, `1px` `--line` bottom border. `td`: `padding: 11px 14px`, `font-weight: 600`. Clickable rows (`tr.is-click`) highlight with `var(--card-2)` on hover.
- **Status Pills (`.pill`):** `height: 24px`, `padding: 0 9px`, `gap: 6px`, `font-size: 12px`, `font-weight: 600`, `radius: 7px`, leading `6x6px` square-rounded (`2px` radius) `::before` dot. Semantic modifiers: `--good`, `--warn`, `--bad`, `--info`, `--accent`.
- **Avatars (`.av`):** Circular (`50%`) monochrome tonal tiles (`--h0`..`--h5`) with bold initials (`--sm: 26px`, default `34px`, `--lg: 48px`, `--xl: 72px`) and optional `10px` live green `.av__dot`.
- **Progress Stepper (`.steps`):** 4-node horizontal track (`Paid → Packing → Shipped → Delivered` or batch stages). `22x22px` circular `.steps__dot`, completed `.is-done` (`--accent` fill + white check), active `.is-now` (`2px` `--hl` ring + centered `--hl` dot), `2px` connecting bar.

## 5. Feedback, Modals & Overlays

- **Slide-Over Drawer (`.drawer`):** Floating card (`top: 10px; bottom: 10px; right: 10px`), `width: min(480px, calc(100vw - 20px))`, `radius: 22px`, `var(--shadow-lg)`.
- **Modal (`.modal`):** Centered over `.scrim` (`rgba(20, 18, 14, 0.36)` light / `rgba(0, 0, 0, 0.60)` dark), `width: min(500px, 100%)` (`.modal--wide` `760px`), `radius: 22px`.
- **Command Palette (`.finder`):** `top: 12vh`, `width: min(620px, calc(100vw - 24px))`, `radius: 18px`, `60px` search input (`17px`), grouped list (`max-height: min(56vh, 460px)`), keyboard hint footer.
- **Toast Notifications (`.toasts > .toast`):** Bottom-center (`bottom: 22px`), inverted dark pill (`#1c1b1f` light / `#f2f0ec` dark), `radius: 13px`, `padding: 11px 11px 11px 16px`, green check icon (or orange warning `.is-warn`), optional Undo/action button.
- **Empty State (`.empty`):** Centered column (`padding: 40px 20px`, `gap: 8px`), `52x52px` `.empty__icon` tile (`radius: 15px`), `15px` semibold title, `12.5px` muted guidance (`max-width: 36ch`).

