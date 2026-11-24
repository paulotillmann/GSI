# Dashboard Pattern Example — Favora Design System

This example reproduces the **Overview** layout: fixed `#0d0d0d` sidebar, sticky topbar with search/clock/actions, asymmetric `.ov-row--a` (`1.55fr 1fr`) and `.ov-row--b` (`1.2fr 0.95fr 1.1fr`), and stepped neutral `.kpi` tiles with sparklines.

## 1. CSS Foundation (Framework-Agnostic)

```css
/* Load Urbanist 400..700 + bind tokens from tokens/colors.json */
.app { min-height: 100dvh; background: var(--bg); color: var(--ink); font-family: var(--font); font-variant-numeric: tabular-nums; }
.side { position: fixed; inset: 0 auto 0 0; width: var(--side-w); background: var(--side-bg); color: var(--side-ink); padding: 16px 14px 14px; display: flex; flex-direction: column; gap: 10px; z-index: 30; }
.main { margin-left: var(--side-w); min-height: 100vh; display: flex; flex-direction: column; }
.content { width: 100%; max-width: var(--max); margin: 0 auto; padding: 6px 28px 48px; }

.kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--gap); margin-bottom: var(--gap); }
.kpi { min-height: 124px; border-radius: var(--r-lg); padding: 16px 18px 14px; background: var(--tile-1); color: var(--tile-ink); box-shadow: inset 0 0 0 1px var(--line); display: flex; flex-direction: column; }
.kpi--2 { background: var(--tile-2); } .kpi--3 { background: var(--tile-3); } .kpi--4 { background: var(--tile-4); }

.ov-row { display: grid; gap: var(--gap); margin-bottom: var(--gap); }
.ov-row--a { grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); }
.ov-row--b { grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.95fr) minmax(0, 1.1fr); }

@media (width <= 1279px) {
  .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ov-row--b { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (width <= 999px) { .ov-row--a, .ov-row--b { grid-template-columns: 1fr; } }
@media (width <= 760px) {
  .side { display: none; }
  .main { margin-left: 0; }
  .kpis--scroll { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; }
  .kpis--scroll .kpi { flex: 0 0 78%; scroll-snap-align: start; }
}
```

## 2. React / Next.js Component Structure

```tsx
export function KpiTile({ index, label, icon, value, delta, positive, comparison, sparkPath }: KpiProps) {
  return (
    <a className={`kpi kpi--${index}`} href="#/report/summary">
      <div className="kpi__label">{icon}<span>{label}</span></div>
      <div className="kpi__value">{value}</div>
      <div className="kpi__foot">
        {delta && <span className={`delta ${positive ? 'delta--up' : 'delta--down'}`}>{positive ? '↑' : '↓'} {delta}</span>}
        <small>{comparison}</small>
        {sparkPath && (
          <svg className="spark" viewBox="0 0 92 30" aria-hidden="true">
            <path className="spark__area" d={`${sparkPath} L92 30 L0 30 Z`} />
            <path d={sparkPath} />
          </svg>
        )}
      </div>
    </a>
  );
}
```

## 3. Cross-Stack Adaptation Notes

- **Vue 3:** Bind `document.documentElement.dataset.theme = theme` (`'light' | 'dark'`) and `classList.toggle('is-rail', isCollapsed)` so all CSS tokens update without component prop drilling.
- **Flutter:** Map `--bg` (`0xFFEFEFEF`), `--card` (`0xFFFCFCFC`), `--side-bg` (`0xFF0D0D0D`), `--hl` (`0xFFF0541A`) into `ThemeExtension`, use `BorderRadius.circular(18)` with `Border.all(color: Color(0x14000000), width: 1)`, and set `fontFeatures: [FontFeature.tabularFigures()]` on `TextTheme`.
- **Bubble.io:** Create Style presets for `Card - Elevated` (`#FCFCFC`, 1px solid `#00000014`, roundness `18`), `KPI Tile` (`#E6E6E6`, roundness `18`), and `Button - Primary` (`#111111`, text `#FFFFFF`, roundness `11`), using `Row` / `Column` containers with `16px` gaps and conditional visibility at `Current page width <= 760` for the bottom tabbar.

