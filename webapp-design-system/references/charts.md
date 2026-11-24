# Data Visualization & Charts — Favora Design System

## 1. Engine & Global Rules (Verified)

- **Zero External Libraries:** Verified `window.Chart`, `ApexCharts`, `echarts`, `d3`, and `Recharts` are all `undefined`. Every visualization is custom-engineered with semantic HTML/CSS Flexbox/Grid + inline `<svg>`.
- **Monochrome + Vermilion Discipline:** Charts avoid multi-hue rainbows. Primary data uses `--data` (`#1c1c1c` light / `#ececec` dark), comparison/prior period uses `--data-2` / `--muted` / `--card-3`, and **only the active/current time bucket, final conversion step, or goal progress arc** uses `--hl` (`#f0541a` light / `#ff6a33` dark).
- **Shared Grid & Axis Spec:**
  - Horizontal gridlines: `1px dashed var(--line-2)` (`rgba(0,0,0,0.15)` light / `rgba(255,255,255,0.15)` dark).
  - Baseline (`0`): `1px solid var(--line-2)`.
  - Axis tick labels: `11px` (`--fs-2xs`), `font-weight: 600`, `color: var(--muted)`, tabular numbers.
- **Shared Tooltip (`.charttip`):**
  - Inverted surface (`rgb(28, 27, 31)` light / `rgb(242, 240, 236)` dark), `border-radius: 9px`, `padding: 7px 10px`, `box-shadow: var(--shadow)`.
  - Bold title `13.5px` (`700`), muted subtitle `11px` (`600`, `opacity: 0.75`).

## 2. Chart Types & Exact Specifications

### A. Vertical Bar Chart with Ghost Comparison (`.bars`)
- **Used on:** Overview (`Today, hour by hour`, `316px` height), Report Channels (`Web shop over time`), Product Detail Drawer (`.bars--compact`).
- **Structure:** Flexbox columns (`.bars__col`, `gap: 6px`) inside `.bars` (`padding: 4px 0 26px 44px`). Each `.bars__track` (`max-width: 46px`) layers `.bars__ghost` (`left: 4%; right: 4%`, `background: var(--card-3)`) behind `.bars__bar` (`left: 18%; right: 18%`, `background: color-mix(in oklab, var(--data) 62%, var(--card))`), scaled via `transform: scale(1, ratio)` with `transform-origin: 50% 100%`.
- **Corners:** `border-radius: 6px 6px 2px 2px` (rounded top, crisp base).
- **Active/Current Bucket (`.is-hi`):** Bar switches to `--hl` (`#f0541a`) and X-axis label switches to `--hl-text` (`#b33a0b`) with `font-weight: 700`.

### B. Smooth Area & Line Comparison Chart (`.area` / `svg.area__svg`)
- **Used on:** Sales Report Summary (switchable between Revenue, Orders, Shop visits, Units sold).
- **SVG Specs:** `viewBox="0 0 1046 262"`, `padding-left: 46px` for Y-axis ticks.
  - Primary curve (`.area__line`): `fill: none; stroke: var(--data); stroke-width: 2.2px; stroke-linecap: round; stroke-linejoin: round`.
  - Gradient fill (`.area__fill`): `url(#areaFill)` (subtle vertical fade under primary line).
  - Prior-period curve (`.area__cmp`): `stroke: var(--muted); stroke-width: 1.6px; stroke-dasharray: 4, 5; opacity: 0.7`.
  - Hover guide & point: `.area__cursor` (`1px` `var(--line-2)`), `.area__dot` (`fill: var(--paper); stroke: var(--data); stroke-width: 2.5px`).

### C. Sparklines (`svg.spark`)
- **Used on:** Overview KPI tiles (`viewBox="0 0 92 30"`), Report key selector tiles (`84x26`), Product catalogue cards.
- **Styling:** `stroke: currentcolor; stroke-width: 1.8px; stroke-linecap: round; stroke-linejoin: round; fill: none`. Underlay `.spark__area` uses `fill: currentcolor; opacity: 0.12`. Uses `--muted` by default and `--hl` when parent report card is `[aria-pressed="true"]`.

### D. Donut Progress Ring (`.ring`)
- **Used on:** Overview `Gift season` card (`148x148px` SVG, `r="67"`, `stroke-width: 14`).
- **Styling:** `.ring__track` in `var(--card-3)`, `.ring__arc` in `var(--hl)` with `stroke-linecap: round`. Center overlay `.ring__in` displays `34px` (`--fs-display`) percentage (`23%`) above `12px` muted sub-figure (`£6.85k`).

### E. Diverging Cashflow Bars + Net Line (`.flow`)
- **Used on:** Payments Ledger (`In and out, day by day`).
- **Structure:** Each column splits into `.flow__half--up` (inflow bars, `max-width: 22px`, `border-radius: 4px 4px 1px 1px`, `color-mix(in oklab, var(--data) 72%, var(--card))`, `--hl` on latest day) and `.flow__half--down` (outflow bars, `border-radius: 1px 1px 4px 4px`, `color-mix(in oklab, var(--data-2) 38%, var(--card))`). An overlaid SVG `.flow__net` draws the continuous net balance path (`stroke: var(--ink); stroke-width: 2px`).

### F. Conversion Funnel (`.fn__steps`)
- **Used on:** Sales Report Summary (`From visit to paid`).
- **Data Rule:** Bar width uses **square-root scaling** (`sqrt(step / max)`) so small conversion steps (e.g. `1,184 / 47,647 = 2.5%`) remain visually readable.
- **Styling:** `height: 26px`, `border-radius: 8px`, `background: var(--card-3)` track. Standard bars use a fine vertical-stripe `repeating-linear-gradient(90deg, ... 0 10px, ... 10px 11px)` texture; the final `Paid` step uses solid `var(--hl)`.

### G. Stacked Split Bar (`.split`)
- **Used on:** Sales Report Summary (`The shelf`, `height: 16px`, `gap: 3px`, `border-radius: 5px`). Displays proportional family shares using monochrome ramp `--c1`..`--c5`.

### H. 5×5 Regional Tile Map (`.tmap`)
- **Used on:** Sales Report Summary (`--compact`) & Regions tab.
- **Structure:** `5x5` CSS Grid (`gap: 6px`, `max-width: 420px`), `aspect-ratio: 1 / 1` rounded tiles (`12px`). Intensity computed dynamically via `color-mix(in oklab, var(--data) var(--k), var(--card-2))`. Deep tiles (`.is-deep`) flip text to `--accent-ink`; clicked tile shows `.is-sel` (`2.5px` `--ink` inset ring + drop shadow) and updates the detail panel.

### I. 7×8 Purchase Heatmap (`.heat`)
- **Used on:** Sales Report Summary (`When people buy`, days `Mon–Sun` × 3h buckets `0h–21h`).
- **Structure:** CSS Grid (`gap: 4px`), cells `height: 22px`, `border-radius: 5px`, peak cell outlined via `inset 0 0 0 2px var(--ink)`.

### J. Linear Progress Meters (`.meter` & `.level`)
- **`.meter`:** `height: 8px` (`7px` in sidebar goal), `radius: 8px`, track `var(--card-3)`, fill `var(--hl)` (with `.is-warn`, `.is-bad`, `.is-good` variants).
- **`.level`:** `height: 6px`, `min-width: 70px`, `radius: 6px` stock-level bar inside tables (`--up`, `--warn`, `--down`).

