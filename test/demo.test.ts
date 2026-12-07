import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, updateOrder } from "../src/lib/db";
import { addDemoOrders, countDemoOrders, deleteDemoOrders, makeDemoOrders } from "../src/lib/demo";
import { seedMenu } from "../src/lib/seed";
import { addDays } from "../src/lib/time";

describe("demo orders", () => {
  beforeEach(async () => {
    await db.orders.clear();
  });

  it("covers the 9 weeks before today and never today", () => {
    const orders = makeDemoOrders(seedMenu, "2026-11-27");
    const dates = new Set(orders.map((o) => o.businessDate));
    expect(dates.size).toBe(63);
    expect(dates.has("2026-11-27")).toBe(false);
    expect(dates.has("2026-09-25")).toBe(true);
    expect(dates.has("2026-09-24")).toBe(false);
    expect(orders.every((o) => o.status === "paid" && o.dirty === 0 && o.id.startsWith("demo-"))).toBe(true);
    expect(orders.every((o) => o.total === o.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0))).toBe(true);
  });

  it("is the same every time for the same day", () => {
    expect(makeDemoOrders(seedMenu, "2026-11-27")).toEqual(makeDemoOrders(seedMenu, "2026-11-27"));
  });

  it("varies from week to week, so period comparisons show real changes", () => {
    const orders = makeDemoOrders(seedMenu, "2026-11-27");
    const perWeek = ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16"].map(
      (mon) => orders.filter((o) => o.businessDate >= mon && o.businessDate < addDays(mon, 7)).length,
    );
    expect(new Set(perWeek).size).toBeGreaterThan(1);
  });

  it("stays local even after being edited, and deletes without touching real orders", async () => {
    await db.orders.put({ ...makeDemoOrders(seedMenu, "2026-11-27")[0], id: "real-1", dirty: 1 });
    const n = await addDemoOrders(seedMenu, "2026-11-27");
    expect(await countDemoOrders()).toBe(n);

    const first = (await db.orders.where("id").startsWith("demo-").first())!;
    await updateOrder(first.id, (o) => ({ ...o, status: "void", voidReason: "test" }));
    expect((await db.orders.get(first.id))?.dirty).toBe(0);
    expect(await db.orders.where("dirty").equals(1).count()).toBe(1);

    await deleteDemoOrders();
    expect(await countDemoOrders()).toBe(0);
    expect(await db.orders.get("real-1")).toBeDefined();
  });
});
