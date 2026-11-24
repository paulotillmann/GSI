# Responsive Behavior — Favora Design System

All breakpoints and rules below were verified from `index-DNibUuC1.css`, `overview-CnnJ1Yt7.css`, `report-B1-6UfOW.css`, and live Chrome DevTools emulation at `1440x900`, `768x1024`, and `375x812`.

## 1. Verified Breakpoint Matrix

| Breakpoint | Shell & Navigation | Layout Grids | Controls & Tables |
| --- | --- | --- | --- |
| **Desktop (`> 1279px`)** | `252px` sidebar (collapsible to `84px`), full breadcrumbs, `300px` search button, full clock + date pill | `.kpis`: 4 cols; `.grid3`: 3 cols; `.ov-row--a`: `1.55fr 1fr`; `.ov-row--b`: `1.2fr 0.95fr 1.1fr` | Full multi-column tables; `40px` buttons; `18px` card radius |
| **Laptop (`<= 1279px`)** | Sidebar collapse button hidden (`.side .collapse { display: none }`), `.wide-only` hidden | `.kpis`: 2 cols; `.grid3`: 2 cols; `.ov-row--b`: 2 cols with `.ov-wait` full-width below | `.rp-keys` switches to 2 cols; `.sgks` adjusts |
| **Compact Header (`<= 1100px`)** | `.topsearch` collapses to `40x40px` icon button; `.clockpill__date` hides (time only) | Same as Laptop | Same as Laptop |
| **Tablet (`<= 999px`)** | Sidebar remains visible (auto-rail at narrower widths like `768px`) | `.content` padding `4px 18px 40px`; `.formgrid`, `.grid2`, `.grid3`, `.ov-row--a/b`, `.rp-row*` all stack to **1 column** | Packing bench switches to single-column selector; Settings/Help/Reviews grids stack |
| **Table Narrow (`<= 860px`)** | Same as Tablet | Same as Tablet | `.table .hide-sm` columns hidden |
| **Mobile (`<= 760px`)** | `.side` hidden (`display: none`); topbar shows hamburger `.top__menu`, `.top__brand` mark, `.top__title`; **fixed bottom `.tabbar` (5 tabs: Overview, Report, Orders, Products, More)** + `.allpages` sheet | `--gap: 12px`; `.content` padding `0 14px calc(96px + safe-area)`; `.kpis--scroll` becomes horizontal snap-scroll (`78%` card width) | `.card` radius `14px`, padding `16px`; `.kpi` min-height `108px`, `18px` value, sparklines hidden; `.table--stack` converts rows into **2×2 grid cards** (`main / end / sub / tag`); `.drawer` & `.modal` convert into **bottom sheets** (`border-radius: 20px 20px 0 0`, `max-height: 92dvh`, `.sheet__grip` handle); inputs forced to `16px` |
| **Small Phone (`<= 380px`)** | `.top__brand` hidden; `.top__in` padding `0 10px`, `gap: 6px` | Same as Mobile | Same as Mobile |

## 2. Height & Input-Modality Queries (Verified)

- **`(height <= 820px) and (width >= 761px)`:** Compacts `.snav__item` to `36px` (`40px` in rail).
- **`(height <= 720px) and (width >= 761px)`:** Hides `.side__goal` widget so sidebar links fit without crowding.
- **`(height <= 640px) and (width >= 761px)`:** Further compacts `.snav__item` to `34px`, hides `.side__wx`, and unsticks `.top`.
- **`(height <= 500px) and (width <= 1000px)`:** Activates mobile bottom-tabbar layout in landscape phone mode with `44px` compact tabs.
- **`(pointer: coarse)` / `(hover: none)`:** Enforces `>= 44px` minimum touch target sizes on buttons, segmented controls, icon buttons, tabs, nav items, and expands hit areas on switches, checkboxes, and steppers via `::after` pseudo-elements; sets inputs to `16px` to prevent iOS Safari zoom.
- **`(prefers-reduced-motion: reduce)`:** Sets all transitions and animations to `0.001ms`.

