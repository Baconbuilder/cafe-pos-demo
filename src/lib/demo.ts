import { db, notifyChange, type LocalOrder } from "./db";
import { addDays } from "./time";
import type { Menu, Order, OrderLine } from "./types";

// Sample orders for trying out the reports. They stay on this device: their ids start
// with DEMO_PREFIX, saveOrder never marks them for upload, and they can all be removed
// with deleteDemoOrders() without touching real orders.

export const DEMO_PREFIX = "demo-";

export const isDemoId = (id: string) => id.startsWith(DEMO_PREFIX);

/** 1–6, fixed per item, so the same items are always the best sellers. */
function weight(id: string): number {
  let h = 7;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 1009;
  return 1 + ((h * h) % 6);
}

/**
 * Small seeded random generator, so the same day always gets the same orders. The key is
 * hashed first: nearby dates give nearby raw seeds, and without the hash their first draws
 * come out almost the same, so every Monday would get the same number of orders.
 */
function random(key: string) {
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  let s = ((h >>> 0) % 2147483646) + 1;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  next();
  next();
  return next;
}

/**
 * Orders for the `days` business days before `today` (today itself is left alone so the
 * real daily order numbers aren't affected). Busier at weekends and around lunch, with
 * popular items picked more often and some drinks usually paired with a bagel.
 */
export function makeDemoOrders(menu: Menu, today: string, days = 63): LocalOrder[] {
  const items = menu.items.filter((i) => !i.soldOut);
  if (items.length === 0) return [];
  const drinks = items.filter((i) => menu.categories.find((c) => c.id === i.categoryId)?.name.includes("食") !== true);
  const food = items.filter((i) => !drinks.includes(i));
  const out: LocalOrder[] = [];

  for (let back = days; back >= 1; back--) {
    const date = addDays(today, -back);
    const rnd = random(date);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    // Weekends are busier, and each week runs a little busier or quieter than the last.
    const week = random(addDays(date, -((weekday + 6) % 7)))();
    const count = Math.round(((weekend ? 22 : 12) + rnd() * 10) * (0.85 + week * 0.3));
    // Some items sell much more than others: each gets a fixed weight from its id.
    const pick = (list: typeof items) => {
      let r = rnd() * list.reduce((s, i) => s + weight(i.id), 0);
      for (const i of list) if ((r -= weight(i.id)) < 0) return i;
      return list[list.length - 1];
    };

    for (let n = 1; n <= count; n++) {
      const lines: OrderLine[] = [];
      const add = (item: (typeof items)[number]) => {
        const temp = item.optionGroupIds.includes("temp") ? [{ groupName: "冰／熱", choiceName: rnd() < 0.7 ? "冰" : "熱", delta: 0 }] : [];
        lines.push({ id: `${DEMO_PREFIX}${date}-${n}-${lines.length}`, itemId: item.id, name: item.name, unitPrice: item.price, qty: 1, options: temp });
      };
      const first = pick(drinks.length ? drinks : items);
      add(first);
      if (food.length && rnd() < 0.45) add(pick(food));
      else if (rnd() < 0.25) {
        const second = pick(items);
        if (second.id !== first.id) add(second);
      }
      // Lunch rush around 12–14, a smaller bump around 16.
      const hour = Math.min(19, Math.max(10, Math.round(13 + (rnd() + rnd() + rnd() - 1.5) * 4)));
      const openedAt = Date.parse(`${date}T${String(hour).padStart(2, "0")}:${String(Math.floor(rnd() * 60)).padStart(2, "0")}:00+08:00`);
      const takeout = rnd() < 0.3;
      const total = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
      const order: Order = {
        id: `${DEMO_PREFIX}${date}-${n}`,
        businessDate: date,
        number: n,
        type: takeout ? "takeout" : "dine_in",
        tableId: null,
        tableName: null,
        status: "paid",
        lines,
        total,
        openedAt,
        updatedAt: openedAt + 15 * 60_000,
        paidAt: openedAt + 15 * 60_000,
        payment: { method: rnd() < 0.7 ? "cash" : "linepay" },
        clearedAt: openedAt + 45 * 60_000,
      };
      out.push({ ...order, dirty: 0 });
    }
  }
  return out;
}

export async function addDemoOrders(menu: Menu, today: string): Promise<number> {
  const orders = makeDemoOrders(menu, today);
  await db.orders.bulkPut(orders);
  notifyChange();
  return orders.length;
}

export async function countDemoOrders(): Promise<number> {
  return db.orders.where("id").startsWith(DEMO_PREFIX).count();
}

export async function deleteDemoOrders(): Promise<number> {
  const n = await db.orders.where("id").startsWith(DEMO_PREFIX).delete();
  notifyChange();
  return n;
}
