# Charts Pattern Example — Favora Design System

All Favora charts are rendered natively with **HTML/CSS Flexbox-Grid + Inline SVG**—no external chart bundles required.

## 1. Vertical Bar Chart with Ghost Comparison (`Today, hour by hour`)

```html
<div class="bars" style="height: 316px;">
  <div class="bars__grid" aria-hidden="true">
    <div><span>£2k</span></div>
    <div><span>£1.5k</span></div>
    <div><span>£1k</span></div>
    <div><span>£500</span></div>
    <div><span>£0</span></div>
  </div>
  <div class="bars__cols" role="img" aria-label="Hourly revenue">
    <!-- Standard hour -->
    <div class="bars__col">
      <div class="bars__track">
        <span class="bars__ghost" style="transform: scale(1, 0.23);"></span>
        <span class="bars__bar" style="transform: scale(1, 0.47);"></span>
      </div>
      <span class="bars__label">11h</span>
    </div>
    <!-- Current / active hour uses .is-hi (vermilion #f0541a) -->
    <div class="bars__col is-hi">
      <div class="bars__track">
        <span class="bars__ghost" style="transform: scale(1, 0.05);"></span>
        <span class="bars__bar" style="transform: scale(1, 0.09);"></span>
      </div>
      <span class="bars__label">14h</span>
    </div>
  </div>
</div>
```

```css
.bars { padding: 4px 0 26px 44px; position: relative; }
.bars__grid { position: absolute; inset: 4px 0 26px; display: flex; flex-direction: column; justify-content: space-between; pointer-events: none; }
.bars__grid div { height: 0; border-top: 1px dashed var(--line-2); position: relative; }
.bars__grid div:last-child { border-top-style: solid; }
.bars__grid span { position: absolute; left: 0; top: -8px; font-size: var(--fs-2xs); font-weight: 600; color: var(--muted); }
.bars__cols { display: flex; align-items: stretch; gap: 6px; height: 100%; position: relative; }
.bars__col { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; position: relative; }
.bars__track { flex: 1; width: 100%; max-width: 46px; display: flex; align-items: flex-end; justify-content: center; position: relative; }
.bars__bar, .bars__ghost { position: absolute; bottom: 0; height: 100%; transform-origin: 50% 100%; border-radius: 6px 6px 2px 2px; }
.bars__ghost { left: 4%; right: 4%; background: var(--card-3); }
.bars__bar { left: 18%; right: 18%; background: color-mix(in oklab, var(--data) 62%, var(--card)); }
.bars__col.is-hi .bars__bar { background: var(--hl); }
.bars__label { position: absolute; bottom: -22px; left: 50%; translate: -50%; font-size: var(--fs-2xs); font-weight: 600; color: var(--muted); white-space: nowrap; }
.bars__col.is-hi .bars__label { color: var(--hl-text); font-weight: 700; }
```

## 2. Donut Progress Ring (`Gift season`)

```html
<div class="ring" style="width: 148px; height: 148px;">
  <svg width="148" height="148" viewBox="0 0 148 148" aria-hidden="true">
    <circle class="ring__track" cx="74" cy="74" r="67" stroke-width="14" />
    <!-- circumference = 2 * pi * 67 ≈ 420.97; 23% filled => dashoffset = 420.97 * (1 - 0.23) = 324.15 -->
    <circle class="ring__arc" cx="74" cy="74" r="67" stroke-width="14"
            stroke-dasharray="420.97" stroke-dashoffset="324.15"
            transform="rotate(-90 74 74)" />
  </svg>
  <div class="ring__in">
    <span class="ov-goal__pct">23%</span>
    <small>£6.85k</small>
  </div>
</div>
```

## 3. Smooth Area / Line Chart (`svg.area__svg`)

- Use `stroke: var(--data); stroke-width: 2.2px; stroke-linecap: round; stroke-linejoin: round; fill: none` for the active series.
- Underlay `<linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">` transitioning `var(--data)` from `0.16` opacity at `0%` to `0` at `100%`.
- Prior-period comparison path `.area__cmp`: `stroke: var(--muted); stroke-width: 1.6px; stroke-dasharray: 4, 5; opacity: 0.7`.
- Hover point `.area__dot`: `fill: var(--paper); stroke: var(--data); stroke-width: 2.5px` paired with vertical `1px var(--line-2)` `.area__cursor` and floating `.charttip` (`#1c1b1f` surface, `#f4f2ee` text).

