import { lineDiscount, lineTotal } from "./order";
import { taipeiHour } from "./time";
import type { Order, PaymentMethod } from "./types";

export interface ItemSales {
  name: string;
  qty: number;
  amount: number;
  /** Paid orders that had this item. */
  orders: number;
}

/** Two items bought on the same order. */
export interface ItemPair {
  a: string;
  b: string;
  /** Paid orders that had both. */
  count: number;
  /** Share of the orders with `a` that also had `b` (0–1). */
  ofA: number;
}

export interface DayReport {
  revenue: number;
  paidCount: number;
  averageTicket: number;
  byMethod: Record<PaymentMethod, { count: number; amount: number }>;
  voidCount: number;
  voidAmount: number;
  /** Total taken off by changed prices on paid orders. */
  discountAmount: number;
  discountCount: number;
  openCount: number;
  openAmount: number;
  dineInCount: number;
  takeoutCount: number;
  items: ItemSales[];
  /** Revenue per hour the order was opened, Taiwan time. */
  byHour: { hour: number; amount: number; count: number }[];
  /** Revenue per business date (only dates with paid orders). */
  byDate: Record<string, { amount: number; count: number }>;
  /** Items most often bought together, most frequent first (only pairs seen on 2+ orders). */
  pairs: ItemPair[];
}

/** Summary of one business day (or any set of orders). Only paid orders count toward revenue. */
export function buildReport(orders: Order[]): DayReport {
  const byMethod: DayReport["byMethod"] = {
    cash: { count: 0, amount: 0 },
    linepay: { count: 0, amount: 0 },
  };
  const items = new Map<string, ItemSales>();
  const hours = new Map<number, { amount: number; count: number }>();
  const byDate: DayReport["byDate"] = {};
  const pairCounts = new Map<string, number>();
  let revenue = 0, paidCount = 0, voidCount = 0, voidAmount = 0, openCount = 0, openAmount = 0;
  let dineInCount = 0, takeoutCount = 0, discountAmount = 0, discountCount = 0;

  for (const o of orders) {
    if (o.status === "merged") continue; // its items are counted on the order they moved to
    // An order left with no items is closed automatically; it was never a real sale or void.
    if (o.status === "void" && o.lines.length === 0) continue;
    if (o.status === "void") {
      voidCount++;
      voidAmount += o.total;
      continue;
    }
    if (o.status === "open") {
      openCount++;
      openAmount += o.total;
      continue;
    }
    paidCount++;
    revenue += o.total;
    if (o.type === "takeout") takeoutCount++;
    else dineInCount++;
    const method = o.payment?.method ?? "cash";
    byMethod[method].count++;
    byMethod[method].amount += o.total;

    const hour = taipeiHour(o.openedAt);
    const h = hours.get(hour) ?? { amount: 0, count: 0 };
    h.amount += o.total;
    h.count++;
    hours.set(hour, h);
    const day = (byDate[o.businessDate] ??= { amount: 0, count: 0 });
    day.amount += o.total;
    day.count++;

    const names = [...new Set(o.lines.filter((l) => l.qty > 0).map((l) => l.name))].sort();
    for (const name of names) {
      const s = items.get(name) ?? { name, qty: 0, amount: 0, orders: 0 };
      s.orders++;
      items.set(name, s);
    }
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const k = `${names[i]}\u0000${names[j]}`;
        pairCounts.set(k, (pairCounts.get(k) ?? 0) + 1);
      }
    }

    for (const line of o.lines) {
      const off = lineDiscount(line);
      if (off !== 0) {
        discountAmount += off;
        discountCount += line.qty;
      }
      // Group by item name (not option) so the list stays short: "紅茶" not "紅茶 冰/熱".
      const key = line.name;
      const s = items.get(key) ?? { name: key, qty: 0, amount: 0, orders: 0 };
      s.qty += line.qty;
      s.amount += lineTotal(line);
      items.set(key, s);
    }
  }

  return {
    revenue,
    paidCount,
    averageTicket: paidCount ? Math.round(revenue / paidCount) : 0,
    byMethod,
    voidCount,
    voidAmount,
    discountAmount,
    discountCount,
    openCount,
    openAmount,
    dineInCount,
    takeoutCount,
    items: [...items.values()].sort((a, b) => b.amount - a.amount || b.qty - a.qty),
    byHour: [...hours.entries()]
      .map(([hour, v]) => ({ hour, ...v }))
      .sort((a, b) => a.hour - b.hour),
    byDate,
    pairs: [...pairCounts.entries()]
      .filter(([, count]) => count >= 2)
      .map(([k, count]) => {
        const [x, y] = k.split("\u0000");
        // Read it from the item ordered less often: "of the 可可貝果 orders, 60% also had 拿鐵".
        const [a, b] = (items.get(x)?.orders ?? 0) <= (items.get(y)?.orders ?? 0) ? [x, y] : [y, x];
        return { a, b, count, ofA: count / Math.max(1, items.get(a)?.orders ?? 1) };
      })
      .sort((p, q) => q.count - p.count || q.ofA - p.ofA),
  };
}

