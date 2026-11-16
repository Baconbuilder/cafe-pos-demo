import { describe, expect, it } from "vitest";
import { addCustom, addItem, isActiveOnTable, lineDiscount, orderTotal, setLinePrice, setNote, setQty } from "./order";
import { moveToIndex } from "./useDragReorder";
import type { MenuItem, Order } from "./types";

const latte: MenuItem = { id: "latte", categoryId: "coffee", name: "咖啡拿鐵", price: 170, soldOut: false, pinned: false, optionGroupIds: [] };
const iced = [{ groupName: "冰／熱", choiceName: "冰", delta: 0 }];
const syrup = [{ groupName: "加果露", choiceName: "榛果", delta: 20 }];

describe("order lines", () => {
  it("bumps quantity when the same item and options are tapped again", () => {
    let lines = addItem([], latte, iced);
    lines = addItem(lines, latte, iced);
    expect(lines).toHaveLength(1);
    expect(lines[0].qty).toBe(2);
  });

  it("keeps different options on separate lines and prices option deltas", () => {
    let lines = addItem([], latte, iced);
    lines = addItem(lines, latte, syrup);
    expect(lines).toHaveLength(2);
    expect(lines[1].unitPrice).toBe(190);
    expect(orderTotal(lines)).toBe(360);
  });

  it("does not merge into a line that has a note", () => {
    let lines = addItem([], latte);
    lines = setNote(lines, lines[0].id, "少冰");
    lines = addItem(lines, latte);
    expect(lines).toHaveLength(2);
  });

  it("removes a line when quantity drops to zero", () => {
    const lines = addItem([], latte);
    expect(setQty(lines, lines[0].id, 0)).toEqual([]);
  });

  it("supports custom-priced lines", () => {
    const lines = addCustom([], "啤酒", 150);
    expect(orderTotal(lines)).toBe(150);
    expect(lines[0].itemId).toBeNull();
  });

  it("only keeps a table taken while its order is unpaid", () => {
    const base = { status: "paid", clearedAt: null } as unknown as Order;
    expect(isActiveOnTable(base)).toBe(false);
    expect(isActiveOnTable({ ...base, status: "open" })).toBe(true);
    expect(isActiveOnTable({ ...base, status: "void", clearedAt: null })).toBe(false);
  });
});

describe("takeout price", () => {
  const withTakeout: MenuItem = { ...latte, takeoutPrice: 150 };

  it("uses the 外帶 price on takeout orders and the 內用 price otherwise", () => {
    expect(addItem([], withTakeout, syrup, "takeout")[0].unitPrice).toBe(170);
    expect(addItem([], withTakeout, [], "dine_in")[0].unitPrice).toBe(170);
    expect(addItem([], withTakeout, [], "takeout")[0].unitPrice).toBe(150);
  });

  it("falls back to the 內用 price when no 外帶 price is set", () => {
    expect(addItem([], latte, [], "takeout")[0].unitPrice).toBe(170);
    expect(addItem([], { ...latte, takeoutPrice: null }, [], "takeout")[0].unitPrice).toBe(170);
  });
});

describe("changing a line's price", () => {
  it("changes every unit and remembers the original price", () => {
    const base = addItem(addItem([], latte), latte);
    expect(setLinePrice(base, "no-such-line", 150)).toBe(base);
    const changed = setLinePrice(base, base[0].id, 150);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ qty: 2, unitPrice: 150, listPrice: 170 });
    expect(orderTotal(changed)).toBe(300);
    expect(lineDiscount(changed[0])).toBe(40);
  });

  it("can split off one unit at the new price (second-cup discount)", () => {
    const base = addItem(addItem([], latte), latte);
    const changed = setLinePrice(base, base[0].id, 120, true);
    expect(changed).toHaveLength(2);
    expect(changed[0]).toMatchObject({ qty: 1, unitPrice: 170 });
    expect(changed[0].listPrice).toBeUndefined();
    expect(changed[1]).toMatchObject({ qty: 1, unitPrice: 120, listPrice: 170 });
    expect(orderTotal(changed)).toBe(290);
  });

  it("goes back to normal when set to the original price", () => {
    const base = addItem([], latte);
    const changed = setLinePrice(base, base[0].id, 100);
    const back = setLinePrice(changed, base[0].id, 170);
    expect(back[0].unitPrice).toBe(170);
    expect("listPrice" in back[0]).toBe(false);
    expect(lineDiscount(back[0])).toBe(0);
  });

  it("keeps the first original price when changed twice", () => {
    const base = addItem([], latte);
    const twice = setLinePrice(setLinePrice(base, base[0].id, 150), base[0].id, 140);
    expect(twice[0]).toMatchObject({ unitPrice: 140, listPrice: 170 });
  });

  it("doesn't add new cups onto a discounted line", () => {
    const base = addItem([], latte);
    const changed = setLinePrice(base, base[0].id, 150);
    const more = addItem(changed, latte);
    expect(more).toHaveLength(2);
    expect(more[1]).toMatchObject({ qty: 1, unitPrice: 170 });
  });
});

describe("drag to reorder", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("moves an item to a new position", () => {
    expect(moveToIndex(list, "a", 2).map((x) => x.id)).toEqual(["b", "c", "a"]);
    expect(moveToIndex(list, "a", 1).map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(moveToIndex(list, "c", 0).map((x) => x.id)).toEqual(["c", "a", "b"]);
  });
  it("returns the same list when nothing moves", () => {
    expect(moveToIndex(list, "b", 1)).toBe(list);
    expect(moveToIndex(list, "zzz", 0)).toBe(list);
  });
});
