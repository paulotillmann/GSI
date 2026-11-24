# Design Overview — Favora Design System

> **Source audited:** `https://demo.codeandchill.store/favora/#/overview`
> **Note:** The floating `BUY THIS TEMPLATE →` promo badge seen on the live demo URL (`https://codeandchill.store/checkout?item=favora&ref=preview`) is an external storefront overlay and is **excluded** from the Design System.

## 1. Visual Identity & Aesthetic Direction

The Favora Design System expresses an **Editorial Tactile Monochrome + Vermilion Highlight** aesthetic designed for operational commerce and financial workspaces:

- **High-Contrast Dark Navigation Anchor:** A permanent obsidian sidebar (`#0d0d0d` in light mode, `#000000` in dark mode) anchors the left edge, establishing immediate spatial hierarchy against the warm stone-gray workspace canvas (`#efefef`).
- **Crisp Layered Surfaces:** Content sits inside `#fcfcfc` off-white cards (`border-radius: 18px`) framed by 1px hairline inset shadows (`rgba(0, 0, 0, 0.08)`) rather than heavy drop shadows.
- **Tonal KPI Differentiation:** Top summary KPIs sit on subtle stepped neutral tiles (`#e6e6e6`, `#ebebeb`, `#e3e3e3`, `#e9e9e9`) rather than loud rainbow gradients, keeping numbers calm and scannable.
- **Surgical Vermilion Accent (`#f0541a`):** Color is rationed strictly for high-intent signals—the active sidebar indicator bar, active tab underline, live/current-period chart bar or progress arc, notification count badges, star ratings, and keyboard focus outlines.
- **Tabular Editorial Numerics:** `Urbanist` (weights `400`–`700`) with global `font-variant-numeric: tabular-nums` ensures every price, order count, percentage, and axis tick aligns vertically across tables, KPI tiles, and feeds.

## 2. Technical Architecture (Verified)

| Layer | Verified Implementation |
| --- | --- |
| **CSS Methodology** | Custom semantic BEM-like class system compiled via **LightningCSS** (`color-mix(in oklab, ...)` and `--lightningcss-light`/`--lightningcss-dark` theme hooks). No Tailwind or Bootstrap. |
| **Theme Engine** | `html[data-theme="light"]` and `html[data-theme="dark"]` switching CSS custom properties at `:root`. |
| **Iconography** | Custom inline `<svg class="ico" viewBox="0 0 24 24">` (`fill: none`, `stroke: currentcolor`, `stroke-width: 1.7px`, rounded caps/joins). |
| **Data Visualization** | Zero third-party chart libraries. All sparklines, area charts, bar charts, diverging cashflow charts, funnels, tilemaps, heatmaps, and donut rings are built with inline SVG + CSS Grid/Flexbox. |
| **Motion** | Unified easing `--ease: cubic-bezier(.22, 1, .36, 1)` with reduced-motion fallback (`0.001ms`). |

## 3. Core Visual Rules (Non-Negotiable)

1. **Keep the sidebar dark in both light and dark modes** (`#0d0d0d` light / `#000000` dark).
2. **Use inset 1px hairline shadows** (`inset 0 0 0 1px var(--line)`) on cards, tiles, and inputs instead of thick `2px` borders.
3. **Never use `#f0541a` as a full-card background**; reserve it for indicators, active underlines, current time/progress fills, star ratings, and focus rings. Primary CTAs use `--accent` (`#111111` light / `#f2f2f2` dark).
4. **Always enable `tabular-nums`** across the application body and numerical cells.
5. **Follow the 4-tier radius discipline:** `9px` (`--r-sm`), `11px` (controls), `18px` (`--r-lg` cards/KPIs), `22px` (`--r-xl` modals/drawers).

