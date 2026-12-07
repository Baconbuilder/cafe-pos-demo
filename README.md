# cafe-pos

**An offline-first point-of-sale and sales-analytics app for small cafés, built and run by one developer.**
Staff take orders on an iPad or a phone, and the owner can check the day's sales from anywhere. The
reports explain the numbers in plain language: what sells, what sells together, when the shop is
busy, and how this week compares with last.

It is in daily use at real cafés, replacing paper order slips, and it runs on Cloudflare's free tier.
This repository is the public copy: the code is the same, and the menu, floor plan and shop name are
demo data.

| | |
| --- | --- |
| **My role** | Sole developer: requirements with the shop owners, UX, front end, back end, deployment, support |
| **Stack** | React 19 · TypeScript · IndexedDB (Dexie) · Cloudflare Workers · D1 (SQLite) · Vitest |
| **Size** | About 5,200 lines of TypeScript and 74 automated tests |
| **Running cost** | $0 a month, with no server to maintain |
| **Works offline** | Every order is saved on the device first, and sync catches up when the connection returns |

![Weekly report with best sellers, item pairs and busy hours](docs/screenshots/report.png)

The UI is in Traditional Chinese, because that is what the staff speak.

## Contents

- [Screenshots](#screenshots)
- [The problem](#the-problem)
- [Sales analytics](#sales-analytics)
- [Features](#features)
- [How it works](#how-it-works)
- [Engineering decisions](#engineering-decisions)
- [Try it locally](#try-it-locally)
- [Deploying your own copy](#deploying-your-own-copy)
- [Project layout](#project-layout)
- [What's next](#whats-next)

## Screenshots

**iPad**

| Floor plan | Taking an order |
| --- | --- |
| ![Floor plan with open tables, two floors and a takeout list](docs/screenshots/floor.png) | ![Order screen with menu tabs](docs/screenshots/order.png) |
| **Checkout** | **Monthly report** |
| ![Cash checkout with quick amounts and change due](docs/screenshots/checkout.png) | ![Monthly report with daily revenue, best sellers, pairs, hours and weekdays](docs/screenshots/report-month.png) |

**Phone.** One café runs on a phone until it buys an iPad, so the phone layout is a real design,
not a squeezed tablet view.

| Floor plan | Taking an order |
| --- | --- |
| <img src="docs/screenshots/phone-floor.png" alt="Phone floor plan" width="300"> | <img src="docs/screenshots/phone-order.png" alt="Phone order screen" width="300"> |

## The problem

A small café has one person at the counter during a rush, unreliable Wi-Fi, and no budget for a
subscription POS. The owner also wants to know how the shop is doing without standing at the till.
The requirements that followed from that:

- **Taking an order never waits on the network.** If the connection drops mid-shift, nothing is lost
  and nobody notices.
- **Every common action takes one or two taps**, with buttons large enough to hit without looking.
- **The owner gets answers, not just totals.** Which items to promote, what to bundle, when to staff up.
- **Running costs are zero**, and there is no server to patch.

## Sales analytics

The report screen covers a day, a week (Monday to Sunday) or a month, and every number is calculated
on the device from the orders it already holds, so reports work offline too.

| Question the owner asks | What the report shows | How it is calculated |
| --- | --- | --- |
| How did we do? | Revenue, paid orders, average ticket, cash vs LINE Pay, discounts, voids | Paid orders only. Voided and merged orders are kept for the audit trail but excluded |
| Better or worse than before? | ▲ / ▼ percentage on the headline cards | Like for like: a day against the same weekday last week, and a week or month in progress against the same number of days of the previous one |
| What sells? | Best sellers, ranked by units or by revenue | Units and revenue per item, plus how many orders included it |
| What sells together? | "常一起點" pairs, e.g. "30% of people who order X also order Y" | Co-occurrence of items within an order. A pair needs at least 2 orders, and the share is relative to the first item's orders |
| When are we busy? | Revenue and orders by hour, and an average per weekday | Grouped by the hour the order was opened, in Taiwan time whatever the device's time zone |
| Which day stood out? | Daily revenue chart; tap a day to open its report | Business days, so a shift that runs past midnight counts as one day |
| Can I do my own analysis? | CSV export for any date range | One row per item sold, ready for Excel or Google Sheets |

Above the cards, one sentence sums up the period, for example: *"Best seller is 青醬義大利麵 (70),
the busiest hour is 13:00–14:00, the best day was Sunday 11/1 ($7,100), and 早午餐套餐 is often
ordered with 青醬義大利麵."* Owners read that sentence even when they skip the charts.

**Sample data.** 設定 → 一般 → 載入示範訂單 generates nine weeks of realistic orders on the device:
weekend peaks, a lunch rush, popular items, typical pairings, and week-to-week variation. A new shop
can see what its reports will look like on day one. Sample orders are never uploaded, and one button
removes them.

## Features

- **Floor plan.** Several floors with a switch in the corner. Each table shows minutes since seating
  and the running total. Drag an empty table onto another to join them (併桌), or drag an occupied
  table onto an empty one to move the guests (換桌). A join can be undone later, and each table gets
  its own items back.
- **Ordering.** Menu tabs with a pinned 常用 tab, required and optional modifiers with price changes,
  notes, custom items, and a sold-out toggle. Tap a line's price to change it. A one-tap discount
  button applies a preset amount the owner sets. The original price is kept, so discounts show up in
  the report.
- **Checkout.** Cash with quick amounts, a keypad and change due, or LINE Pay. Split bills (拆帳) let
  one guest pay for their own items while the rest of the table stays open.
- **Order history.** Void or refund a paid order, with a reason, or switch its payment method. The
  report updates to match.
- **Settings.** Menu editor with drag-to-reorder, a drag-and-drop floor plan editor for each floor,
  shop name, and the hour at which the business day rolls over. Leaving an editor with unsaved
  changes asks first.
- **Several devices.** An iPad at the counter and the owner's phone at home stay in sync through the
  same account.
- **Installable PWA.** Added to the Home Screen, it runs full screen and loads with no connection.
  When a new version is deployed, a bar offers to reload, so an update never interrupts an order.

## How it works

```
iPad or phone (Safari, installed to the Home Screen)
  React UI ─── reports are computed here, from local data
     │  every change is written here first
  IndexedDB (Dexie)  ── orders, menu, floor plan, settings, unsent-change queue
     │  push changed rows, pull newer ones
     │  1.5 s after a change, every 30 s, and when the connection returns
     ▼
Cloudflare Worker   POST /api/sync   GET /api/pull?cursor=   (Bearer token)
     ▼
D1 (SQLite)         orders + config documents, stored as JSON with indexed columns
```

## Engineering decisions

- **Local first.** The UI reads and writes only IndexedDB. Sync runs in the background and its state
  shows in a small badge, so the counter works the same online and offline.
- **Idempotent, last-write-wins sync.** Every order has a client-generated ID and an `updatedAt`
  timestamp. The Worker upserts with `ON CONFLICT ... WHERE excluded.updated_at > orders.updated_at`,
  so retries never double-count and an older copy can never overwrite a newer one.
- **Cursor-based pull.** The pull cursor is `received_at:id`, so paging never skips rows that arrived
  in the same millisecond. A second device, or a replacement iPad, can download everything with the
  same key.
- **Business day, not calendar day.** Orders opened before a configurable cutoff count toward the
  previous day. All date math runs in the Asia/Taipei time zone whatever the device's settings.
- **Pure functions for the hard parts.** Joining, moving and splitting tables and bills, and every
  report figure, are pure functions over plain data. That makes them easy to test and safe to run on
  any device.
- **Safe defaults for real staff.** An order whose items are all removed frees its table instead of
  lingering as a $0 bill. Erasing a device first uploads any unsent orders, and refuses while it can't.
  Editors warn before discarding changes.
- **Phone layout that respects the hardware.** The page itself never scrolls, so a stray swipe can't
  move the till. Lists scroll inside their panels, dialogs become bottom sheets, and a newly added
  item scrolls into view.
- **Small trusted surface.** The API accepts a single shared key compared with
  `crypto.subtle.timingSafeEqual`, caps request size and batch length, and the service worker never
  caches `/api/*`.
- **Tests run the real Worker.** The sync tests call the Worker's `fetch` handler directly against an
  in-memory SQLite database, so client and server are tested together without deploying.

## Try it locally

Requires Node.js 22 or newer (the tests use the built-in `node:sqlite` module).

```sh
npm install
cp .dev.vars.example .dev.vars   # sets the local sync key to "dev-key"
npm run db:migrate:local         # creates a local SQLite database under .wrangler/
npm run dev                      # http://localhost:5173
```

The app works without any setup. For a tour:

1. Tap a table, add a few items, and check out.
2. Open 設定 → 一般 and press 載入示範訂單, then open 報表 and switch between 日, 週 and 月.
3. To try sync, open 設定 → 同步與備份 and enter `dev-key`.

Your browser's developer tools can emulate a phone to see the phone layout.

```sh
npm test            # 74 unit, integration and sync round-trip tests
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
npm run deploy                            # prints https://cafe-pos-demo.<your-subdomain>.workers.dev
npx wrangler secret put POS_KEY           # any long random phrase
```

On the iPad or phone, open the address in Safari, choose Share → Add to Home Screen, launch it from
the icon, and enter the same key under 設定 → 同步與備份.

## Project layout

| Path | Contents |
| --- | --- |
| `src/screens/` | Floor, order, report, history and settings screens |
| `src/components/` | Checkout, keypad, dialogs, floor switch, sync badge, update prompt |
| `src/lib/report.ts` | Report aggregation: revenue, items, pairs, hours, days |
| `src/lib/time.ts` | Business days, weeks and months in Taiwan time |
| `src/lib/tables.ts` | Pure functions for joining, moving and splitting tables and bills |
| `src/lib/db.ts` | IndexedDB schema, order creation and daily numbering |
| `src/lib/sync.ts` | Upload and download queue |
| `src/lib/demo.ts` | Sample-order generator for trying the reports |
| `src/lib/seed.ts` | Demo menu and floor plan used on first launch |
| `worker/index.ts` | Sync API |
| `migrations/` | D1 schema |
| `test/` | Sync, table and sample-data tests against the Worker with a SQLite-backed D1 stand-in |

## What's next

These are being planned with the café owners, ordered by value to the shop:

- **Owner PIN** for voids, price changes, settings and reports.
- **End-of-day cash count (日結)**, with a blind count: staff enter the cash before seeing the
  expected amount, and any difference is logged.
- **Stock for items sold whole** (desserts, bread): counts down with each sale and marks the item
  sold out at zero.
- **Prep suggestions and a sales forecast** by weekday and hour, built from sales history.
- **Ingredient stock and cost per cup**, using recipes, purchase records and periodic counts, with
  a weekly count to correct the estimate.
