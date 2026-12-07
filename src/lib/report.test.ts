import { describe, expect, it } from "vitest";
import { ordersToCsv } from "./csv";
import { buildReport } from "./report";
import type { Order } from "./types";

function order(partial: Partial<Order>): Order {
  return {
    id: Math.random().toString(36).slice(2),
    businessDate: "2026-10-31",
    number: 1,
    type: "dine_in",
    tableId: "A1",
    tableName: "A1",
    status: "paid",
    lines: [{ id: "l1", itemId: "latte", name: "咖啡拿鐵", unitPrice: 170, qty: 2, options: [] }],
    total: 340,
    openedAt: Date.UTC(2026, 9, 31, 6, 15), // 14:15 Taipei
    updatedAt: 1,
    paidAt: Date.UTC(2026, 9, 31, 6, 20),
    payment: { method: "cash", received: 500 },
    ...partial,
  };
}

describe("day report", () => {
  const orders = [
    order({ number: 1 }),
    order({ number: 2, type: "takeout", tableId: null, tableName: null, payment: { method: "linepay" }, total: 150,
      lines: [{ id: "l2", itemId: "americano", name: "美式咖啡", unitPrice: 150, qty: 1, options: [] }] }),
    order({ number: 3, status: "void", voidReason: "點錯單" }),
    order({ number: 4, status: "open", paidAt: null, payment: null, total: 80 }),
  ];
  const r = buildReport(orders);

  it("counts only paid orders toward revenue", () => {
    expect(r.revenue).toBe(490);
    expect(r.paidCount).toBe(2);
    expect(r.averageTicket).toBe(245);
  });

  it("splits by payment method", () => {
    expect(r.byMethod.cash).toEqual({ count: 1, amount: 340 });
    expect(r.byMethod.linepay).toEqual({ count: 1, amount: 150 });
  });

  it("reports voided and still-open orders separately", () => {
    expect(r.voidCount).toBe(1);
    expect(r.openCount).toBe(1);
    expect(r.openAmount).toBe(80);
  });

  it("ranks items by amount and groups by Taipei hour", () => {
    expect(r.items[0]).toEqual({ name: "咖啡拿鐵", qty: 2, amount: 340, orders: 1 });
    expect(r.byHour).toEqual([{ hour: 14, amount: 490, count: 2 }]);
  });

  it("exports one CSV row per line with a BOM for Excel", () => {
    const csv = ordersToCsv(orders);
    expect(csv.startsWith("﻿營業日,單號")).toBe(true);
    const rows = csv.trim().split("\r\n");
    expect(rows).toHaveLength(5);
    expect(rows[1]).toContain("咖啡拿鐵");
    expect(rows[1]).toContain("現金");
    expect(rows[3]).toContain("點錯單");
  });

  it("quotes CSV cells that contain commas or quotes", () => {
    const csv = ordersToCsv([order({ lines: [{ id: "x", itemId: null, name: 'A, "B"', unitPrice: 1, qty: 1, options: [] }] })]);
    expect(csv).toContain('"A, ""B"""');
  });
});

describe("discounts", () => {
  it("adds up price changes on paid orders only", () => {
    const discounted = [
      { id: "a", itemId: "latte", name: "咖啡拿鐵", unitPrice: 170, qty: 1, options: [] },
      { id: "b", itemId: "latte", name: "咖啡拿鐵", unitPrice: 120, listPrice: 170, qty: 1, options: [] },
    ];
    const r = buildReport([
      order({ lines: discounted, total: 290 }),
      order({ status: "open", lines: discounted, total: 290 }),
      order({ status: "void", lines: discounted, total: 290 }),
    ]);
    expect(r.discountAmount).toBe(50);
    expect(r.discountCount).toBe(1);
    expect(r.revenue).toBe(290);
    const csv = ordersToCsv([order({ lines: discounted, total: 290 })]);
    expect(csv).toContain("原價");
    expect(csv.split("\r\n")[2]).toContain(",120,170,1,120,");
  });
});

describe("week and month reports", () => {
  const line = (name: string, price: number, id = name) => ({ id, itemId: null, name, unitPrice: price, qty: 1, options: [] });
  const orders = [
    order({ businessDate: "2026-11-23", lines: [line("拿鐵", 110), line("可可貝果", 90)], total: 200 }),
    order({ businessDate: "2026-11-24", lines: [line("拿鐵", 110), line("可可貝果", 90)], total: 200 }),
    order({ businessDate: "2026-11-24", lines: [line("拿鐵", 110), line("美式", 100)], total: 210 }),
    order({ businessDate: "2026-11-25", lines: [line("拿鐵", 110, "a"), line("拿鐵", 110, "b")], total: 220 }),
  ];
  const r = buildReport(orders);

  it("adds up revenue per business date", () => {
    expect(r.byDate["2026-11-24"]).toEqual({ amount: 410, count: 2 });
    expect(Object.keys(r.byDate)).toHaveLength(3);
  });

  it("finds items bought together on two or more orders, read from the rarer item", () => {
    expect(r.pairs).toEqual([{ a: "可可貝果", b: "拿鐵", count: 2, ofA: 1 }]);
  });

  it("counts orders per item once, even with two lines of it", () => {
    expect(r.items.find((i) => i.name === "拿鐵")?.orders).toBe(4);
  });
});
