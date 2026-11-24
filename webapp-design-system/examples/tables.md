# Tables & Responsive Cards Pattern Example — Favora Design System

This example reproduces the **Orders** and **Invoices** operational table pattern: flush `.card--flush`, `.toolbar` with search `.inwrap`, `.chip` filter bar with counts, sortable `th`, hairline rows, `.pill` status tags, and mobile `.table--stack` 2×2 card transformation.

## 1. CSS Specification

```css
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 14px; }
.toolbar .inwrap { flex: 1 1 240px; max-width: 340px; position: relative; display: flex; align-items: center; }
.toolbar .inwrap > .ico { position: absolute; left: 12px; width: 18px; height: 18px; color: var(--muted); pointer-events: none; }
.toolbar .inwrap .input { padding-left: 38px; }
.toolbar__spacer { flex: 1 1 0%; }

.table-wrap { overflow-x: auto; position: relative; }
.table { width: 100%; border-collapse: collapse; font-size: var(--fs-md); }
.table th { text-align: left; font-size: var(--fs-xs); font-weight: 600; color: var(--muted); padding: 10px 14px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.table td { padding: 11px 14px; border-bottom: 1px solid var(--line); font-weight: 600; vertical-align: middle; white-space: nowrap; }
.table tr:last-child td { border-bottom: 0; }
.table tbody tr.is-click { cursor: pointer; }
.table tbody tr.is-click:hover td { background: var(--card-2); }
.table .r { text-align: right; }

.pill { height: 24px; padding: 0 9px; border-radius: 7px; font-size: var(--fs-xs); font-weight: 600; display: inline-flex; align-items: center; gap: 6px; background: var(--card-3); color: var(--ink-2); }
.pill::before { content: ""; width: 6px; height: 6px; border-radius: 2px; background: currentcolor; }
.pill--good { background: var(--good-soft); color: var(--good); }
.pill--warn { background: var(--warn-soft); color: var(--warn); }
.pill--bad { background: var(--bad-soft); color: var(--bad); }
.pill--info { background: var(--info-soft); color: var(--info); }
.pill--accent { background: var(--hl-soft); color: var(--hl-text); }

@media (width <= 760px) {
  .table--stack thead { display: none; }
  .table--stack, .table--stack tbody { display: block; width: 100%; }
  .table--stack tr {
    display: grid; grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "main end" "sub tag";
    align-items: center; gap: 4px 12px; padding: 12px 16px; border-bottom: 1px solid var(--line);
  }
  .table--stack td { display: none; border: 0; padding: 0 !important; background: transparent !important; }
  .table--stack td.m-main { display: block; grid-area: main; }
  .table--stack td.m-end { display: block; grid-area: end; text-align: right; }
  .table--stack td.m-sub { display: block; grid-area: sub; font-size: var(--fs-sm); color: var(--muted); font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
  .table--stack td.m-tag { display: block; grid-area: tag; justify-self: end; }
}
```

## 2. HTML / JSX Structure

```html
<div class="toolbar">
  <div class="inwrap">
    <svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input class="input" placeholder="Order, customer, town or product" />
  </div>
  <div class="chips" role="group" aria-label="Order status">
    <button class="chip" aria-pressed="true">Everything <span class="badge">916</span></button>
    <button class="chip" aria-pressed="false">To pack <span class="badge">59</span></button>
    <button class="chip" aria-pressed="false">Delivered <span class="badge">736</span></button>
  </div>
</div>

<div class="card card--flush">
  <div class="table-wrap">
    <table class="table table--stack">
      <thead>
        <tr>
          <th>Order</th><th>Customer</th><th>Items</th><th>Channel</th><th>Status</th><th class="r">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr class="is-click">
          <td class="m-sub"><b>HH-25124</b> · 14:24</td>
          <td class="m-main"><div class="cell"><span class="av">CH</span><div class="cell__text"><b>Chloe Hughes</b><small>Edinburgh</small></div></div></td>
          <td>2× Wildflower Honey</td>
          <td class="muted">Web shop</td>
          <td class="m-tag"><span class="pill pill--accent">To pack</span></td>
          <td class="r m-end">£20.95</td>
        </tr>
      </tbody>
    </table>
  </div>
</div>
```

