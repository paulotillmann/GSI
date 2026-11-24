# Page & Route Inventory — Favora Webapp Audit

**Target URL:** `https://demo.codeandchill.store/favora/#/overview`
**Audit Status:** All routes below were actively navigated, rendered, and visually captured in Chrome. No routes were blocked by authentication in demo mode (signing out opens the demo Sign-In modal prefilled with demo credentials).

## 1. Primary Routes & Subroutes (All Verified)

| Group | Route | Page / View | Key Components & Patterns | Screenshot Reference |
| --- | --- | --- | --- | --- |
| **SHOP** | `#/overview` | Overview (Home) | `.phead`, 4 `.kpi` tiles + sparklines, Hourly `.bars` chart, live order feed, stock meters, `Gift season` `.ring`, `Waiting on someone` triage list | `01-overview-desktop-light.png`, `02-overview-desktop-dark.png` |
| **SHOP** | `#/report` / `#/report/summary` | Sales report: Summary | Segmented range (`7 days`..`Year`), Export btn, 4 interactive `.rp-key` selector tiles, `.area__svg` chart, `.fn__steps` funnel, `.split` shelf bar, compact `.tmap`, `.heat` heatmap, summary card | `09-sales-report-summary.png` |
| **SHOP** | `#/report/channels` | Sales report: Channels | 4 channel progress cards (active bordered card), daily `.bars` chart, channel breakdown table | `10-sales-report-channels.png` |
| **SHOP** | `#/report/products` | Sales report: Best sellers | Wide product performance ranking table with sparklines and deltas | `11-sales-report-best-sellers.png` |
| **SHOP** | `#/report/regions` | Sales report: Regions | Interactive 5×5 UK `.tmap`, selected region detail panel, 2-column ranked progress bars | `12-sales-report-regions.png` |
| **SHOP** | `#/orders` / `#/orders/all` | Orders: All orders | Search input, `.chip` filter bar with count `.badge`s, channel `<select>`, `.table--stack` with date dividers & `.pill` status, Load more button | `13-orders-all-table.png` |
| **SHOP** | `#/orders/all/:id` | Order Detail Drawer | Floating right `.drawer`, 4-step `.steps` tracker, line items, customer card, action footer | `16-order-detail-drawer.png` |
| **SHOP** | `#/orders/bench` | Orders: Packing bench | Courier collection countdown banner, 3-column Kanban (*To pack*, *On the bench*, *Gone today*) with `.pcard` cards | `15-orders-packing-bench-kanban.png` |
| **SHOP** | `#/products` / `#/products/catalogue` | Products: Catalogue | Search + family `.chip` filters, 4-col `.pc` card grid with `.ptile`, stock `.pill`, star ratings, sparkline | `17-products-catalogue-grid.png` |
| **SHOP** | `#/products/catalogue/:sku` | Product Detail Drawer | `.drawer` with active switch, 3-week `.bars--compact`, stock `.meter`, latest review | `21-product-detail-drawer.png` |
| **SHOP** | `#/products/stock` | Products: Stock | Reorder threshold table with `.level` meters and inline `Restock` buttons | `19-products-stock.png` |
| **SHOP** | `#/products/batches` | Products: Harvest batches | 3-col batch cards with 4-stage `.steps`, 3 `.dstats` mini-boxes, `.meter`, conditional disabled/active actions | `20-products-harvest-batches.png` |
| **SHOP** | `#/customers` / `#/customers/people` | Customers: People | Customer directory table with monochrome `.av` initials, order count, spend, last seen | `22-customers-people.png` |
| **SHOP** | `#/customers/segments` | Customers: Segments | 3-col segment KPI cards (`sgks`) + customer group cards | `23-customers-segments.png` |
| **SHOP** | `#/customers/wholesale` | Customers: Wholesale | Trade accounts list (`wss`) with credit terms and balance indicators | `24-customers-wholesale.png` |
| **MONEY** | `#/payments` / `#/payments/ledger` | Payments: Ledger | 4 `.kpi` summary tiles, `.flow` diverging cashflow + net line chart, search + `.chip` filter, transaction table | `25-payments-ledger.png` |
| **MONEY** | `#/payments/payouts` | Payments: Payouts | Connected bank card + scheduled payout history | `26-payments-payouts.png` |
| **MONEY** | `#/payments/refunds` | Payments: Refunds | Refund triage cards (`rfs`) with photo attachments and approve/decline actions | `27-payments-refunds.png` |
| **MONEY** | `#/invoices` | Invoices | 3 `.kpi` tiles, status `.chip` filters, invoice table (`Draft`, `Sent`, `Paid`, `Overdue`) | `28-invoices-list.png` |
| **MONEY** | `#/invoices/:id` | Invoice Detail Drawer | `.drawer` containing `--paper` (`#fdfdfd`) printable invoice sheet + send/PDF actions | `29-invoice-paper-drawer.png` |
| **FEEDBACK** | `#/reviews` / `#/reviews/inbox` | Reviews: Inbox | Sticky rating summary card (`4.28 ★` + 5-tier `.meter` distribution) + review feed cards with inline reply | `30-reviews-inbox.png` |
| **FEEDBACK** | `#/reviews/ideas` | Reviews: Ideas box | Feedback submission form + upvotable idea cards | `35-reviews-ideas-box.png` |
| **UTILITY** | `#/settings/shop` | Settings: Shop | Shop profile & operational preferences form | `31-settings-shop.png` |
| **UTILITY** | `#/settings/team` | Settings: Team & roles | Staff table with `.av--staff` monochrome avatars & role badges | `32-settings-team-roles.png` |
| **UTILITY** | `#/settings/alerts` | Settings: Notifications | `.row-set` list with `42x24px` `.switch` toggles + `.seg` digest frequency | `33-settings-notifications.png` |
| **UTILITY** | `#/settings/data` | Settings: Data | Export/reset operational data cards | `34-settings-data.png` |
| **UTILITY** | `#/help` | Help | Searchable FAQ accordion + `Ask us` support form (`.input`, `.textarea`, `.btn--primary`) | `36-help-faq-form.png` |
| **AUTH** | (Sign out action) | Sign-in Modal | Full-viewport `.signin` overlay with `.mark--lg`, `Email`/`Password`, `.btn--block` | `37-sign-in-modal.png` |

## 2. Global Overlays & Responsive States Captured

- **Command Palette (`⌘K`), Notifications Popover, `+ New` Dropdown, Account Menu, Keyboard Shortcuts Modal, Restock Modal, New Order Modal, New Product Modal** (`03`–`08`, `14`, `18`).
- **Tablet `768x1024`** (`38-overview-tablet-768.png`) & **Mobile `375x812`** (`39`–`41`).

