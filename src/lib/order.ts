import { newId } from "./id";
import type { ChosenOption, MenuItem, Order, OrderLine, OrderType } from "./types";

/** The item's price for this kind of order: 外帶 uses its 外帶 price when one is set. */
export function itemPrice(item: MenuItem, type: OrderType): number {
  return type === "takeout" && item.takeoutPrice != null ? item.takeoutPrice : item.price;
}

export function unitPrice(basePrice: number, options: ChosenOption[]): number {
  return basePrice + options.reduce((sum, o) => sum + o.delta, 0);
}

export function lineTotal(line: OrderLine): number {
  return line.unitPrice * line.qty;
}

export function orderTotal(lines: OrderLine[]): number {
  return lines.reduce((sum, l) => sum + lineTotal(l), 0);
}

/** How much less than the original price this line was charged (0 if unchanged). */
export function lineDiscount(line: OrderLine): number {
  return line.listPrice != null ? (line.listPrice - line.unitPrice) * line.qty : 0;
}

export function itemCount(lines: OrderLine[]): number {
  return lines.reduce((sum, l) => sum + l.qty, 0);
}

function sameOptions(a: ChosenOption[], b: ChosenOption[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((o, i) => o.groupName === b[i].groupName && o.choiceName === b[i].choiceName);
}

/**
 * Add one unit of a menu item. Tapping the same item with the same options again
 * bumps the quantity of the existing line instead of adding a new one.
 */
export function addItem(
  lines: OrderLine[],
  item: MenuItem,
  options: ChosenOption[] = [],
  type: OrderType = "dine_in",
): OrderLine[] {
  const price = unitPrice(itemPrice(item, type), options);
  // Lines with a note or a changed price stay separate, so a discount never spreads to new cups.
  const existing = lines.find(
    (l) =>
      l.itemId === item.id && !l.note && l.listPrice == null && l.unitPrice === price && sameOptions(l.options, options),
  );
  if (existing) {
    return lines.map((l) => (l === existing ? { ...l, qty: l.qty + 1 } : l));
  }
  return [
    ...lines,
    {
      id: newId(),
      itemId: item.id,
      name: item.name,
      unitPrice: price,
      qty: 1,
      options,
    },
  ];
}

/** A one-off line with a typed name and price, for things not on the menu. */
export function addCustom(lines: OrderLine[], name: string, price: number): OrderLine[] {
  return [...lines, { id: newId(), itemId: null, name, unitPrice: price, qty: 1, options: [] }];
}

/** Change a line's quantity; zero or less removes it. */
export function setQty(lines: OrderLine[], lineId: string, qty: number): OrderLine[] {
  if (qty <= 0) return lines.filter((l) => l.id !== lineId);
  return lines.map((l) => (l.id === lineId ? { ...l, qty } : l));
}

/**
 * Charge a different unit price for a line (e.g. second-cup or takeout discount).
 * With `onlyOne` on a line of several, one unit is split off at the new price.
 * Setting it back to the original price removes the change.
 */
export function setLinePrice(lines: OrderLine[], lineId: string, price: number, onlyOne = false): OrderLine[] {
  const line = lines.find((l) => l.id === lineId);
  if (!line) return lines;
  const original = line.listPrice ?? line.unitPrice;
  const priced = (l: OrderLine): OrderLine => {
    const { listPrice: _old, ...rest } = l;
    return price === original ? { ...rest, unitPrice: price } : { ...rest, unitPrice: price, listPrice: original };
  };
  if (onlyOne && line.qty > 1) {
    return lines.flatMap((l) =>
      l.id === lineId ? [{ ...l, qty: l.qty - 1 }, { ...priced(l), id: newId(), qty: 1 }] : [l],
    );
  }
  return lines.map((l) => (l.id === lineId ? priced(l) : l));
}

export function setNote(lines: OrderLine[], lineId: string, note: string): OrderLine[] {
  return lines.map((l) => (l.id === lineId ? { ...l, note: note.trim() || undefined } : l));
}

export function optionsLabel(options: ChosenOption[]): string {
  return options.map((o) => o.choiceName).join("、");
}

/** A table is taken while it has an unpaid order. Paying (or voiding) frees it. */
export function isActiveOnTable(o: Order): boolean {
  return o.status === "open";
}
