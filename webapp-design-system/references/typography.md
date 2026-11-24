# Typography — Favora Design System

## 1. Font Family & Loading (Verified)

- **Primary Font:** `"Urbanist", system-ui, -apple-system, "Segoe UI", sans-serif`
- **Google Fonts Import:** `https://fonts.googleapis.com/css2?family=Urbanist:wght@400..700&display=swap`
- **Visual Fallback (when Urbanist is unavailable):** `Plus Jakarta Sans` or `DM Sans` (geometric sans with clean open counters).
- **Global Numeric Rule:** `font-variant-numeric: tabular-nums` is enforced on `body` and `.num` so metrics, currency values, timestamps, and table columns align vertically without jitter during live updates.
- **Font Smoothing:** `-webkit-font-smoothing: antialiased`.

## 2. Type Scale (`:root` Verified)

| Token | Size (px) | Size (rem) | Common Usage |
| --- | --- | --- | --- |
| `--fs-2xs` | `11px` | `0.6875rem` | Section labels, sidebar group headers, chart ticks, delta pills, counters |
| `--fs-xs` | `12px` | `0.75rem` | `<small>`, table headers (`th`), status pills, KPI footer context |
| `--fs-sm` | `12.5px` | `0.78125rem` | Compact buttons, chips, segmented buttons, card subtitles, form labels |
| `--fs-md` | `13.5px` | `0.84375rem` | Default buttons, sidebar items, breadcrumbs, tabs, table cells |
| `--fs-base` | `14px` | `0.875rem` | Body default (`font-weight: 500`, `line-height: 1.45`), inputs/selects |
| `--fs-lg` | `15px` | `0.9375rem` | Card headings (`.chead h2/h3`), large buttons, notification header |
| `--fs-xl` | `17px` | `1.0625rem` | Command palette input, drawer stat figures, mobile topbar title |
| `--fs-2xl` | `20px` | `1.25rem` | Modal headings, order summary totals, mobile drawer heading |
| `--fs-3xl` | `22px` | `1.375rem` | KPI values (`.kpi__value`, `.rp-key__value`), desktop drawer heading |
| `--fs-4xl` | `26px` | `1.625rem` | Funnel headline conversion rate (`2.5%`) |
| `--fs-display` | `34px` | `2.125rem` | Donut ring central percentage (`23%`) |

## 3. Heading & Component Hierarchy

| Element / Role | Font Size | Weight | Line Height | Letter Spacing | Color |
| --- | --- | --- | --- | --- | --- |
| **H1 Page Title (`.phead h1`)** | `clamp(28px, 2.6vw, 38px)` (`38px` at 1440px) | `600` | `1.04` | `-0.025em` | `--ink` |
| **H1 Sign-In (`.signin__card h1`)** | `30px` | `600` | `1.15` | `-0.025em` | `--ink` |
| **H2 Drawer Title (`.drawer__head h2`)** | `22px` (mobile `20px`) | `700` | `1.15` | `-0.02em` | `--ink` |
| **H2 Modal Title (`.modal__head h2`)** | `20px` | `700` | `1.2` | `-0.015em` | `--ink` |
| **H2/H3 Card Title (`.chead h2, h3`)** | `15px` | `600` | `1.25` | `-0.005em` | `--ink` |
| **KPI Value (`.kpi__value`)** | `22px` (mobile `18px`) | `600` | `1.1` | `-0.01em` | `--tile-ink` |
| **Page Subtitle (`.phead p`)** | `14px` | `500` | `1.45` | `normal` | `--muted` (`max-width: 70ch`) |
| **Sidebar Group (`.side__group`)** | `11px` | `700` | `1.45` | `0.08em` (`uppercase`) | `--side-muted` |
| **Buttons (`.btn`)** | `13.5px` (`.btn--sm` `12.5px`, `.btn--lg` `15px`) | `600` | `1` | `normal` | `--ink` / `--accent-ink` |
| **Form Inputs (`.input`, `.select`)** | `14px` (mobile `16px` forced) | `500` | `normal` | `normal` | `--ink` |
| **Table Headers (`th`)** | `12px` | `600` | `1.35` | `normal` | `--muted` |
| **Table Cells (`td`)** | `13.5px` | `600` (`500` when `.muted`) | `1.45` | `normal` | `--ink` |

