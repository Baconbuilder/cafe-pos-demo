# cafe-pos

An offline-first point-of-sale app for a small cafe, built to run on a single iPad at the counter.
Staff open a table or a takeout order, add items, take cash or LINE Pay, and see the day's totals.
I built it to replace a paper order log, and it runs entirely on Cloudflare's free tier.

This repository is a public copy of the project. The menu, floor plan and shop name are demo data.

| Floor | Order |
| --- | --- |
| ![Floor plan with open tables](docs/screenshots/floor.png) | ![Order screen](docs/screenshots/order.png) |
| **Checkout** | **Daily report** |
| ![Cash checkout with change](docs/screenshots/checkout.png) | ![Daily report](docs/screenshots/report.png) |

The UI is in Traditional Chinese because that is what the staff use.

## The problem

A small cafe has one person at the counter during a rush, an unreliable Wi-Fi connection, and no
budget for a subscription POS. The requirements that followed from that:

- Taking an order can never wait on the network. If the connection drops mid-shift, nothing is lost
  and nobody notices.
- Every common action is one or two taps, with buttons large enough to hit without looking.
- Running costs are zero, and there is no server to maintain.
- The owner can export a day or a date range to a spreadsheet for accounting.

## Features

- **Floor plan.** Tables show minutes since seating and the running total. Dragging an empty table
  onto another joins them into one order (併桌); dragging an occupied table onto an empty one moves
  the guests (換桌). A join can be undone later, and each table gets its own items back.
- **Ordering.** Menu tabs with a pinned "常用" tab, required and optional modifiers (hot or iced,
  milk, syrup) with price deltas, notes, custom items, and a sold-out toggle. Tapping a line's price
  overrides it, and the original price is kept so discounts show up in the report. Takeout orders
  use a separate takeout price per item.
- **Checkout.** Cash with quick amounts, a keypad and change due, or LINE Pay. Split bills
  (拆帳) let one guest pay for their own items while the rest of the table stays open.
- **Reports.** Revenue, order count, average ticket, cash and LINE Pay totals, discounts, voids,
  sales by item and by hour, and CSV export for any date range.
- **Order history.** Void or refund a paid order, or switch its payment method, with the change
  reflected in the report.
- **Settings.** Menu editor with drag-to-reorder, a drag-and-drop floor plan editor, shop name, and
  the hour at which the business day rolls over.
- **Installable PWA.** Added to the iPad's Home Screen, it runs full screen and loads with no
  connection. When a new version is deployed, a bar asks before reloading so an update never
  interrupts an order.

## Tech stack

| Layer | Choice |
| --- | --- |
| Front end | React 19, TypeScript, Vite, `vite-plugin-pwa` (Workbox) |
| Local storage | IndexedDB through Dexie, with `dexie-react-hooks` for live queries |
| Back end | Cloudflare Worker (TypeScript), about 200 lines |
| Database | Cloudflare D1 (SQLite) |
| Tests | Vitest, `fake-indexeddb`, and a D1 stand-in built on Node's `node:sqlite` |

## How it works

```
iPad (Safari, installed to Home Screen)
  React UI
     │  every change is written here first
  IndexedDB (Dexie)  ── orders, menu, floor plan, settings, unsent-change queue
     │  push changed rows, pull newer ones
     │  debounced after each change, every 30 s, and when the connection returns
     ▼
Cloudflare Worker   POST /api/sync   GET /api/pull?cursor=   (Bearer token)
     ▼
D1 (SQLite)         orders + config documents, stored as JSON with indexed columns
```

Design decisions worth pointing out:

- **Local first.** The UI reads and writes only IndexedDB. Sync runs in the background and its
  state is shown in a small badge, so the counter works the same online and offline.
- **Idempotent, last-write-wins sync.** Every order has a client-generated ID and an `updatedAt`
  timestamp. The Worker upserts with `ON CONFLICT ... WHERE excluded.updated_at > orders.updated_at`,
  so retries never double-count and an older copy can never overwrite a newer one.
- **Cursor-based pull.** The pull cursor is `received_at:id`, so paging never skips rows that
  arrived in the same millisecond. A second device, or a replacement iPad, can download everything
  with the same key.
- **Business day, not calendar day.** Orders opened before a configurable cutoff (05:00 by default)
  count toward the previous day, so a late shift is reported as one day. All date math is done in
  the Asia/Taipei time zone regardless of the device's settings.
- **Safe device reset.** "Erase this device" first uploads any unsent orders, and refuses while it
  can't (for example offline), so a reset can't lose sales.
- **Small trusted surface.** The API accepts a single shared key compared with
  `crypto.subtle.timingSafeEqual`, caps request size and batch length, and never caches `/api/*`
  in the service worker.
- **Tests run the real Worker.** The sync tests call the Worker's `fetch` handler directly against
  an in-memory SQLite database, so client and server are tested together without deploying.

## Running it locally

Requires Node.js 22 or newer (the tests use the built-in `node:sqlite` module).

```sh
npm install
cp .dev.vars.example .dev.vars   # sets the local sync key to "dev-key"
npm run db:migrate:local         # creates a local SQLite database under .wrangler/
npm run dev                      # http://localhost:5173
```

The app works without any setup. To try sync, open 設定 → 同步與備份 and enter `dev-key`.

```sh
npm test            # unit tests and the sync round trip
npm run typecheck
```

Local development never touches a Cloudflare account. `wrangler.jsonc` ships with a placeholder
`database_id`, so any `--remote` command fails until you create your own database.

## Deploying your own copy

Needs a Cloudflare account (the free plan is enough).

```sh
npx wrangler login
npx wrangler d1 create cafe-pos-demo-db   # paste the printed database_id into wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put POS_KEY           # any long random phrase
npm run deploy                            # prints https://cafe-pos-demo.<your-subdomain>.workers.dev
```

On the iPad, open the address in Safari, choose Share → Add to Home Screen, launch it from the
icon, and enter the same key under 設定 → 同步與備份.

## Project layout

| Path | Contents |
| --- | --- |
| `src/screens/` | Floor, order, report, history and settings screens |
| `src/components/` | Checkout, keypad, dialogs, sync badge, update prompt |
| `src/lib/db.ts` | IndexedDB schema, order creation and daily numbering |
| `src/lib/tables.ts` | Pure functions for joining, moving and splitting tables and bills |
| `src/lib/sync.ts` | Upload and download queue |
| `src/lib/report.ts` | Daily report aggregation and CSV export |
| `src/lib/seed.ts` | Demo menu and floor plan used on first launch |
| `worker/index.ts` | Sync API |
| `migrations/` | D1 schema |
| `test/` | Sync and table tests against the Worker with a SQLite-backed D1 stand-in |
