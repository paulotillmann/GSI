# Color Palette — Favora Design System

All colors below were extracted directly from `:root` and `[data-theme="dark"]` in the live `index-DNibUuC1.css` stylesheet.

## 1. Light Theme (`[data-theme="light"]` / `:root`)

### Surfaces & Neutrals
| Token | CSS Variable | HEX / Alpha | RGB / RGBA | Usage |
| --- | --- | --- | --- | --- |
| Canvas Background | `--bg` | `#efefef` | `rgb(239, 239, 239)` | Viewport & sticky header background |
| Card Surface | `--card` | `#fcfcfc` | `rgb(252, 252, 252)` | Elevated cards, modals, drawers, inputs |
| Recessed Surface | `--card-2` | `#f4f4f4` | `rgb(244, 244, 244)` | Segmented tracks, hover rows, icon tiles |
| Overlay / Track | `--card-3` | `#0000000f` | `rgba(0, 0, 0, 0.059)` | Progress tracks, ghost bars, neutral badges |
| Solid Hover | `--solid-2` | `#e8e8e8` | `rgb(232, 232, 232)` | Interactive recessed tile hover |
| Paper Surface | `--paper` | `#fdfdfd` | `rgb(253, 253, 253)` | Printable invoice sheet & line-chart point fill |

### Text & Hairline Borders
| Token | CSS Variable | HEX / Alpha | RGB / RGBA | Usage |
| --- | --- | --- | --- | --- |
| Primary Ink | `--ink` | `#111111` | `rgb(17, 17, 17)` | Headings, values, active labels |
| Secondary Ink | `--ink-2` | `#333333` | `rgb(51, 51, 51)` | Form labels, neutral pills, secondary copy |
| Muted Ink | `--muted` | `#5f5f5f` | `rgb(95, 95, 95)` | Subtitles, breadcrumbs, axis ticks, table headers |
| Hairline Border | `--line` | `#00000014` | `rgba(0, 0, 0, 0.078)` | Card borders, row dividers, tab underline track |
| Strong Border | `--line-2` | `#00000026` | `rgba(0, 0, 0, 0.149)` | Input rings, outline buttons, dashed gridlines |

### Sidebar (Always Dark)
| Token | CSS Variable | Value | Usage |
| --- | --- | --- | --- |
| Sidebar Background | `--side-bg` | `#0d0d0d` | Fixed left navigation surface |
| Sidebar Text | `--side-ink` | `#f5f5f5` | Nav labels, brand title |
| Sidebar Muted | `--side-muted` | `#a3a3a3` | Group headers (`SHOP`, `MONEY`, `FEEDBACK`), icons |
| Sidebar Line | `--side-line` | `#ffffff1c` | Dividers, card inset rings |
| Sidebar Hover | `--side-hover` | `#ffffff0f` | Hover fill on inactive links |
| Sidebar Active Pill | `--side-pill` | `#262626` | Active nav pill & subnav active item |
| Sidebar Card | `--side-card` | `#ffffff0d` | Search trigger, goal widget, account button |

### Brand, Highlight & Semantic Status
| Token | CSS Variable | Light Value | Dark Value | Usage |
| --- | --- | --- | --- | --- |
| Primary Accent | `--accent` | `#111111` | `#f2f2f2` | Primary CTAs, active chips, checked switches |
| Accent Hover | `--accent-hi` | `#000000` | `#ffffff` | Primary CTA hover |
| Accent Ink | `--accent-ink` | `#ffffff` | `#0b0b0b` | Text/icon on `--accent` |
| Vermilion Highlight | `--hl` | `#f0541a` | `#ff6a33` | Active sidebar bar/icon, tab line, ring/bar highlight, focus ring |
| Highlight Soft | `--hl-soft` | `#f0541a1f` | `#ff6a3326` | Input focus halo, accent pill background |
| Highlight Text | `--hl-text` | `#b33a0b` | `#ff8b5f` | Accessible orange text on light/dark cards |
| Good / Up | `--good` / `--up` | `#17744b` | `#57d394` | Positive deltas, delivered/paid pills, live dot |
| Good Soft | `--good-soft` | `#1e8c5a21` | `#46c88224` | Positive pill/delta background |
| Bad / Down | `--bad` / `--down` | `#b42318` | `#ff7b6e` | Errors, overdue/out-of-stock pills, destructive actions |
| Bad Soft | `--bad-soft` | `#cd2d1e1c` | `#ff6e5f24` | Error/negative pill background |
| Warning | `--warn` | `#855400` | `#f3b950` | Low stock, pending reply, warning meter |
| Warning Soft | `--warn-soft` | `#e2a0122b` | `#f3b95024` | Warning pill background |
| Info | `--info` | `#1f5bbd` | `#7fb0ff` | Sent invoices, informational states |
| Info Soft | `--info-soft` | `#2b6cd61f` | `#6ea5ff26` | Info pill background |

## 2. KPI Tiled Neutrals & Data Visualization Palette

- **KPI Tiles (Light):** `--tile-1: #e6e6e6`, `--tile-2: #ebebeb`, `--tile-3: #e3e3e3`, `--tile-4: #e9e9e9`, `--tile-5: #e5e5e5`, `--tile-ink: #111111`, `--tile-muted: rgba(0, 0, 0, 0.64)`.
- **KPI Tiles (Dark):** `--tile-1: #1f1f1f`, `--tile-2: #1c1c1c`, `--tile-3: #222222`, `--tile-4: #1e1e1e`, `--tile-5: #202020`, `--tile-ink: #f2f2f2`, `--tile-muted: rgba(242, 242, 242, 0.68)`.
- **KPI Delta Pills (High-Contrast Override):**
  - Light mode: `.delta--up` uses `#0d5a31` on `rgba(255, 255, 255, 0.62)`; `.delta--down` uses `#8e1a26` on `rgba(255, 255, 255, 0.62)`.
  - Dark mode: `.delta--up` uses `#8fe3b6` on `rgba(0, 0, 0, 0.25)`; `.delta--down` uses `#ffadb6` on `rgba(0, 0, 0, 0.25)`.
- **Chart Series & Grayscale Ramp:** `--data: #1c1c1c` (dark `#ececec`), `--data-2: #9a9a9a` (`#6e6e6e`), `--data-3: #5f5f5f` (`#a3a3a3`), plus `--c1`..`--c6` (`#111`, `#3f3f3f`, `#6b6b6b`, `#8f8f8f`, `#b0b0b0`, `#555`).
- **Inverted Floating Overlays (Toasts & Chart Tooltips):**
  - Light mode: Background `rgb(28, 27, 31)` (`#1c1b1f`), Text `rgb(244, 242, 238)` (`#f4f2ee`).
  - Dark mode: Background `rgb(242, 240, 236)` (`#f2f0ec`), Text `rgb(28, 27, 31)` (`#1c1b1f`).

