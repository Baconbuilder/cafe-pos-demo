import { describe, expect, it } from "vitest";
import {
  addJoinedTables,
  joinGroups,
  leaveGroup,
  mergeOrders,
  moveTable,
  orderTables,
  removeGroup,
  splitLines,
  tablesLabel,
  unmergeOrders,
} from "./tables";
import type { Order, OrderLine, TableDef } from "./types";

const line = (id: string, qty = 1, unitPrice = 100): OrderLine => ({ id, itemId: id, name: id, unitPrice, qty, options: [] });
const order = (id: string, tableId: string, lines: OrderLine[]): Order => ({
  id, businessDate: "2026-11-01", number: 1, type: "dine_in", tableId, tableName: tableId,
  status: "open", lines, total: 0, openedAt: 1, updatedAt: 1,
});
const table = (id: string): TableDef => ({ id, name: id, seats: 2, shape: "square", x: 0, y: 0 });

describe("換桌", () => {
  it("moves an order to another table", () => {
    const o = moveTable(order("x", "D5", []), "D5", table("A1"));
    expect([o.tableId, o.tableName]).toEqual(["A1", "A1"]);
  });
  it("moves just a joined table of a merged order", () => {
    const { target } = mergeOrders(order("y", "D6", [line("b")]), order("x", "D5", [line("a")]));
    const moved = moveTable(target, "D5", table("A1"));
    expect(tablesLabel(moved)).toBe("D6+A1");
  });
});

describe("併桌 and 取消併桌", () => {
  const d5 = order("x", "D5", [line("a"), line("c", 2)]);
  const d6 = order("y", "D6", [line("b")]);

  it("moves the items over and keeps the source as an empty placeholder", () => {
    const { target, source } = mergeOrders(d6, d5);
    expect(target.lines.map((l) => l.id)).toEqual(["b", "a", "c"]);
    expect(target.lines[1].fromOrderId).toBe("x");
    expect(orderTables(target).map((t) => t.id)).toEqual(["D6", "D5"]);
    expect(source).toMatchObject({ status: "merged", lines: [], mergedInto: "y" });
  });

  it("puts each table's items back, and keeps items added after merging on the target", () => {
    const merged = mergeOrders(d6, d5);
    const withMore = { ...merged.target, lines: [...merged.target.lines, line("new")] };
    const { target, sources } = unmergeOrders(withMore, [merged.source]);
    expect(target.lines.map((l) => l.id)).toEqual(["b", "new"]);
    expect(target.mergedTables).toEqual([]);
    expect(sources[0]).toMatchObject({ id: "x", status: "open", tableId: "D5", mergedInto: null });
    expect(sources[0].lines.map((l) => l.id)).toEqual(["a", "c"]);
    expect(sources[0].lines[0].fromOrderId).toBeUndefined();
  });

  it("restores three-way merges to all three tables", () => {
    const a5 = order("z", "A5", [line("z1")]);
    const step1 = mergeOrders(d6, d5);
    const step2 = mergeOrders(a5, step1.target); // D6 group joined onto A5
    expect(tablesLabel(step2.target)).toBe("A5+D6+D5");
    const { target, sources } = unmergeOrders(step2.target, [step1.source, step2.source]);
    expect(target.lines.map((l) => l.id)).toEqual(["z1"]);
    const byId = Object.fromEntries(sources.map((s) => [s.id, s]));
    expect(byId.x.lines.map((l) => l.id)).toEqual(["a", "c"]);
    expect(byId.y.lines.map((l) => l.id)).toEqual(["b"]);
    expect(byId.y.tableId).toBe("D6");
  });

  it("leaves a table closed if all its items were already paid", () => {
    const merged = mergeOrders(d6, d5);
    const paidOff = { ...merged.target, lines: merged.target.lines.filter((l) => !l.fromOrderId) };
    const { sources } = unmergeOrders(paidOff, [merged.source]);
    expect(sources[0].status).toBe("merged");
  });
});

describe("拆帳", () => {
  it("takes whole lines and parts of lines", () => {
    const { taken, left } = splitLines([line("a"), line("b", 3), line("c")], { a: 1, b: 2 });
    expect(taken.map((l) => [l.name, l.qty])).toEqual([["a", 1], ["b", 2]]);
    expect(left.map((l) => [l.name, l.qty])).toEqual([["b", 1], ["c", 1]]);
    expect(new Set([...taken, ...left].map((l) => l.id)).size).toBe(4);
  });
  it("ignores picks beyond what's there", () => {
    const { taken, left } = splitLines([line("a", 2)], { a: 5, nope: 1 });
    expect(taken[0].qty).toBe(2);
    expect(left).toEqual([]);
  });
});

describe("併桌 before ordering", () => {
  it("groups empty tables, with the table dropped on first", () => {
    let g = joinGroups([], "A1", "A2");
    expect(g).toEqual([["A2", "A1"]]);
    g = joinGroups(g, "A3", "A1"); // onto any table of the group
    expect(g).toEqual([["A2", "A1", "A3"]]);
    g = joinGroups(g, "A1", "B1"); // a table can only be in one group
    expect(g).toEqual([["A2", "A3"], ["B1", "A1"]]);
    expect(joinGroups(g, "B1", "B1")).toBe(g);
  });

  it("drops groups left with one table, and removes whole groups", () => {
    expect(leaveGroup([["A2", "A1"]], "A1")).toEqual([]);
    expect(removeGroup([["A2", "A1"], ["B1", "B2"]], "A1")).toEqual([["B1", "B2"]]);
  });

  it("adds empty tables to an order without duplicates", () => {
    const o = addJoinedTables(order("y", "A2", [line("a")]), [{ id: "A1", name: "A1" }, { id: "A2", name: "A2" }]);
    expect(tablesLabel(o)).toBe("A2+A1");
    expect(o.mergedTables?.[0].orderId).toBeUndefined();
    expect(addJoinedTables(o, [{ id: "A1", name: "A1" }])).toBe(o);
  });

  it("取消併桌 frees tables joined before ordering and keeps every item", () => {
    const o = addJoinedTables(order("y", "A2", [line("a"), line("b")]), [{ id: "A1", name: "A1" }]);
    const { target, sources } = unmergeOrders(o, []);
    expect(target.lines.map((l) => l.id)).toEqual(["a", "b"]);
    expect(target.mergedTables).toEqual([]);
    expect(sources).toEqual([]);
  });
});
