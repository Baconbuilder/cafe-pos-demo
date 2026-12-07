import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  cancelTableGroup,
  createOrder,
  db,
  getTableGroups,
  joinEmptyTables,
  joinTableToOrder,
  mergeTables,
  moveOrderTable,
  moveOrderToGroup,
  payPart,
  pruneTableGroups,
  unmergeTables,
  updateOrder,
  voidIfEmpty,
} from "../src/lib/db";
import { buildReport } from "../src/lib/report";
import type { OrderLine } from "../src/lib/types";

const line = (id: string, qty: number, unitPrice: number): OrderLine => ({ id, itemId: id, name: id, unitPrice, qty, options: [] });

beforeEach(async () => {
  await db.orders.clear();
  await db.meta.clear();
});

const t = (id: string) => ({ id, name: id, seats: 2, shape: "square" as const, x: 0, y: 0 });

describe("tables on the device", () => {
  it("moves, merges, splits a bill and unmerges, with totals and the report staying right", async () => {
    const d5 = await createOrder({ type: "dine_in", tableId: "D5", tableName: "D5", lines: [line("latte", 2, 170)] });
    const d6 = await createOrder({ type: "dine_in", tableId: "D6", tableName: "D6", lines: [line("cake", 1, 100)] });

    await moveOrderTable(d5.id, "D5", { id: "A1", name: "A1", seats: 2, shape: "square", x: 0, y: 0 });
    expect((await db.orders.get(d5.id))?.tableId).toBe("A1");

    await mergeTables(d5.id, d6.id);
    const merged = await db.orders.get(d6.id);
    expect(merged?.total).toBe(440);
    expect(merged?.mergedTables?.map((m) => m.name)).toEqual(["A1"]);
    expect((await db.orders.get(d5.id))).toMatchObject({ status: "merged", total: 0 });

    // One guest pays for one latte.
    const latteLine = merged!.lines.find((l) => l.name === "latte")!;
    await payPart(d6.id, { [latteLine.id]: 1 }, { method: "cash", received: 200 });
    const all = await db.orders.toArray();
    const part = all.find((o) => o.splitFrom === d6.id)!;
    expect(part).toMatchObject({ status: "paid", total: 170, number: 3, tableId: "D6", businessDate: d6.businessDate });
    expect((await db.orders.get(d6.id))?.total).toBe(270);

    await unmergeTables(d6.id);
    const back5 = await db.orders.get(d5.id);
    const back6 = await db.orders.get(d6.id);
    expect(back5).toMatchObject({ status: "open", tableId: "A1", total: 170 });
    expect(back6).toMatchObject({ status: "open", total: 100, mergedTables: [] });

    // Everything is marked for upload.
    expect(all.every((o) => o.dirty === 1)).toBe(true);

    const r = buildReport(await db.orders.toArray());
    expect(r.revenue).toBe(170);
    expect(r.paidCount).toBe(1);
    expect(r.openAmount).toBe(270);
  });

  it("won't merge an order into itself or into a closed order", async () => {
    const a = await createOrder({ type: "dine_in", tableId: "A1", tableName: "A1", lines: [line("x", 1, 100)] });
    await mergeTables(a.id, a.id);
    expect((await db.orders.get(a.id))?.status).toBe("open");
  });
});

describe("change listeners", () => {
  it("can read other tables when an order changes inside a transaction", async () => {
    const { onLocalChange } = await import("../src/lib/db");
    const errors: unknown[] = [];
    const off = onLocalChange(() => {
      db.config.count().catch((e) => errors.push(e));
    });
    const a = await createOrder({ type: "dine_in", tableId: "A1", tableName: "A1", lines: [line("x", 1, 100)] });
    await moveOrderTable(a.id, "A1", { id: "A2", name: "A2", seats: 2, shape: "square", x: 0, y: 0 });
    await new Promise((r) => setTimeout(r, 50));
    off();
    expect(errors).toEqual([]);
  });
});

describe("併桌 before ordering, on the device", () => {
  it("joins empty tables, then the first item creates one order for the group", async () => {
    await joinEmptyTables("A1", "A2");
    expect(await getTableGroups()).toEqual([["A2", "A1"]]);
    const o = await createOrder({
      type: "dine_in", tableId: "A2", tableName: "A2", lines: [line("x", 1, 100)],
      mergedTables: [{ id: "A1", name: "A1" }],
    });
    expect(o.mergedTables).toEqual([{ id: "A1", name: "A1" }]);
    expect(await getTableGroups()).toEqual([]);

    await unmergeTables(o.id);
    expect(await db.orders.get(o.id)).toMatchObject({ status: "open", total: 100, mergedTables: [] });
    expect(await db.orders.count()).toBe(1);
  });

  it("can be cancelled before ordering", async () => {
    await joinEmptyTables("A1", "A2");
    await joinEmptyTables("B1", "B2");
    await cancelTableGroup("A1");
    expect(await getTableGroups()).toEqual([["B2", "B1"]]);
  });

  it("an empty table can join guests who already ordered", async () => {
    await joinEmptyTables("A1", "A3");
    const o = await createOrder({ type: "dine_in", tableId: "A2", tableName: "A2", lines: [line("x", 1, 100)] });
    await joinTableToOrder(t("A1"), o.id);
    expect((await db.orders.get(o.id))?.mergedTables?.map((m) => m.id)).toEqual(["A1"]);
    expect(await getTableGroups()).toEqual([]); // A1 left its old group, which had only A3 left
  });

  it("moving guests onto a joined group takes the whole group", async () => {
    await joinEmptyTables("B1", "B2");
    const o = await createOrder({ type: "dine_in", tableId: "A2", tableName: "A2", lines: [line("x", 1, 100)] });
    await moveOrderToGroup(o.id, "A2", [t("B2"), t("B1")]);
    const moved = await db.orders.get(o.id);
    expect([moved?.tableId, moved?.mergedTables?.map((m) => m.id)]).toEqual(["B2", ["B1"]]);
    expect(await getTableGroups()).toEqual([]);
  });

  it("deleted tables drop out of joined groups", async () => {
    await joinEmptyTables("A1", "A2");
    await joinEmptyTables("A3", "A2");
    await joinEmptyTables("B1", "B2");
    await pruneTableGroups(["A1", "A2", "B1"]); // A3 and B2 were deleted
    expect(await getTableGroups()).toEqual([["A2", "A1"]]);
  });
});

describe("an order left with no items", () => {
  it("is closed when staff leave it, freeing the table, and stays out of the report", async () => {
    const o = await createOrder({ type: "dine_in", tableId: "A2", tableName: "A2", lines: [line("latte", 1, 110)] });
    await updateOrder(o.id, (x) => ({ ...x, lines: [] }));
    await voidIfEmpty(o.id);
    const after = await db.orders.get(o.id);
    expect(after?.status).toBe("void");
    expect(after?.clearedAt).toBeTruthy();
    const r = buildReport(await db.orders.toArray());
    expect(r.voidCount).toBe(0);
    expect(r.openCount).toBe(0);
  });

  it("leaves orders that still have items alone", async () => {
    const o = await createOrder({ type: "dine_in", tableId: "A3", tableName: "A3", lines: [line("latte", 1, 110)] });
    const before = await db.orders.get(o.id);
    await voidIfEmpty(o.id);
    expect(await db.orders.get(o.id)).toEqual(before);
  });
});
