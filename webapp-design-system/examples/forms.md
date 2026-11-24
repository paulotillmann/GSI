# Forms & Modals Pattern Example — Favora Design System

This example covers `.input`, `.select`, `.textarea`, `.switch`, `.check`, `.stepper`, `.seg` segmented controls, validation error rings (`.is-bad`), and modal footers (`.modal`, `.formgrid`).

## 1. CSS Specification

```css
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.field > span { font-size: var(--fs-sm); color: var(--ink-2); font-weight: 600; }
.field small.bad { color: var(--bad); font-size: var(--fs-xs); }

.input, .select, .textarea {
  width: 100%; height: 42px; padding: 0 13px; border: 0; border-radius: 11px;
  background: var(--card); color: var(--ink); font-size: var(--fs-base); font-weight: 500;
  box-shadow: inset 0 0 0 1px var(--line-2);
}
[data-theme="dark"] .input, [data-theme="dark"] .select, [data-theme="dark"] .textarea { background: var(--card-2); }
.textarea { height: auto; min-height: 96px; padding: 11px 13px; line-height: 1.5; resize: vertical; }

.input:focus, .select:focus, .textarea:focus {
  outline: none;
  box-shadow: inset 0 0 0 1.5px var(--ink), 0 0 0 4px var(--hl-soft);
}
.input.is-bad, .textarea.is-bad { box-shadow: inset 0 0 0 1.5px var(--bad); }

.formgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.formgrid .span2 { grid-column: 1 / -1; }
@media (width <= 999px) { .formgrid { grid-template-columns: 1fr; } }
@media (width <= 760px) {
  input:not([type="checkbox"]):not([type="radio"]), select, textarea { font-size: 16px !important; }
}

.switch {
  width: 42px; height: 24px; border-radius: 99px; background: var(--card-3);
  box-shadow: inset 0 0 0 1px var(--line-2); position: relative; flex: 0 0 auto;
}
.switch i {
  position: absolute; top: 3px; left: 3px; width: 18px; height: 18px;
  border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  transition: transform 180ms var(--ease);
}
.switch[aria-checked="true"] { background: var(--accent); box-shadow: none; }
.switch[aria-checked="true"] i { transform: translateX(18px); }
```

## 2. Vue 3 / React Modal Form Pattern

```html
<div class="modal" role="dialog" aria-modal="true" aria-labelledby="new-product-title">
  <div class="modal__head">
    <div style="flex: 1">
      <h2 id="new-product-title">New product</h2>
      <p>Added to the catalogue and stock sheet straight away</p>
    </div>
    <button class="ibtn ibtn--sm ibtn--flat" aria-label="Close">✕</button>
  </div>
  <form class="modal__body formgrid" novalidate>
    <label class="field span2">
      <span>Name</span>
      <input class="input" placeholder="e.g. Lavender Honey" />
    </label>
    <label class="field">
      <span>Retail price (£)</span>
      <input class="input" type="number" step="0.01" placeholder="9.50" />
    </label>
    <label class="field">
      <span>Unit cost (£)</span>
      <input class="input is-bad" type="number" step="0.01" />
      <small class="bad">Enter unit cost to compute margin</small>
    </label>
  </form>
  <div class="modal__foot">
    <button class="btn" type="button">Cancel</button>
    <button class="btn btn--primary" type="submit">Add product</button>
  </div>
</div>
```

## 3. Validation UX Rule

1. Use `novalidate` on operational forms so native browser bubbles never break visual consistency.
2. Mark invalid fields with `.is-bad` + inline `<small class="bad">` AND emit a bottom-center `.toast.is-warn` if the user attempts submission with missing fields.
3. Keep inputs `16px` at `<=760px` and `(pointer: coarse)` to avoid mobile viewport auto-zoom.

