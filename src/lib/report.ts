import { lineDiscount, lineTotal } from "./order";
import { taipeiHour } from "./time";
import type { Order, PaymentMethod } from "./types";

export interface ItemSales {
  name: string;
  qty: number;
  amount: number;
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
}

/** Summary of one business day (or any set of orders). Only paid orders count toward revenue. */
export function buildReport(orders: Order[]): DayReport {
  const byMethod: DayReport["byMethod"] = {
    cash: { count: 0, amount: 0 },
    linepay: { count: 0, amount: 0 },
  };
  const items = new Map<string, ItemSales>();
  const hours = new Map<number, { amount: number; count: number }>();
  let revenue = 0, paidCount = 0, voidCount = 0, voidAmount = 0, openCount = 0, openAmount = 0;
  let dineInCount = 0, takeoutCount = 0, discountAmount = 0, discountCount = 0;

  for (const o of orders) {
    if (o.status === "merged") continue; // its items are counted on the order they moved to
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

    for (const line of o.lines) {
      const off = lineDiscount(line);
      if (off !== 0) {
        discountAmount += off;
        discountCount += line.qty;
      }
      // Group by item name (not option) so the list stays short: "紅茶" not "紅茶 冰/熱".
      const key = line.name;
      const s = items.get(key) ?? { name: key, qty: 0, amount: 0 };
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
  };
}

