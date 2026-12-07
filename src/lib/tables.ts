import { newId } from "./id";
import type { MergedTable, Order, OrderLine, TableDef } from "./types";

// Moving, joining and splitting tables. These are pure functions on orders;
// db.ts saves the results together.

/** Every table an order sits on: its own, then any joined by 併桌. */
export function orderTables(o: Order): { id: string; name: string }[] {
  const own = o.tableId ? [{ id: o.tableId, name: o.tableName ?? "" }] : [];
  return [...own, ...(o.mergedTables ?? []).map(({ id, name }) => ({ id, name }))];
}

/** e.g. "D6+D5" */
export function tablesLabel(o: Order): string {
  return orderTables(o).map((t) => t.name).join("+");
}

/** 換桌: the order (or the joined table `fromTableId`) moves to an empty table. */
export function moveTable(o: Order, fromTableId: string, to: TableDef): Order {
  if (o.tableId === fromTableId) return { ...o, tableId: to.id, tableName: to.name };
  return {
    ...o,
    mergedTables: (o.mergedTables ?? []).map((m) => (m.id === fromTableId ? { ...m, id: to.id, name: to.name } : m)),
  };
}

/**
 * 併桌: move everything on `source` onto `target`. Each moved line remembers where it
 * came from, and `source` is kept (empty, status "merged") so it can be restored.
 */
export function mergeOrders(target: Order, source: Order): { target: Order; source: Order } {
  const moved = source.lines.map((l) => ({ ...l, fromOrderId: l.fromOrderId ?? source.id }));
  const joined = [
    ...(source.tableId ? [{ id: source.tableId, name: source.tableName ?? "", orderId: source.id }] : []),
    ...(source.mergedTables ?? []),
  ];
  return {
    target: { ...target, lines: [...target.lines, ...moved], mergedTables: [...(target.mergedTables ?? []), ...joined] },
    source: { ...source, status: "merged", lines: [], mergedTables: [], mergedInto: target.id },
  };
}

/**
 * 取消併桌: send each joined table's lines back to its own order. Items added after
 * joining stay on `target`. A joined order whose items were all paid already stays closed.
 */
export function unmergeOrders(target: Order, sources: Order[]): { target: Order; sources: Order[] } {
  const restored: Order[] = [];
  for (const m of target.mergedTables ?? []) {
    const src = sources.find((s) => s.id === m.orderId);
    if (!src) continue;
    const lines = target.lines.filter((l) => l.fromOrderId === m.orderId).map(stripFrom);
    restored.push(
      lines.length
        ? { ...src, status: "open", lines, tableId: m.id, tableName: m.name, mergedInto: null }
        : { ...src, mergedInto: target.id },
    );
  }
  const known = new Set((target.mergedTables ?? []).flatMap((m) => (m.orderId ? [m.orderId] : [])));
  const kept = target.lines.filter((l) => !l.fromOrderId || !known.has(l.fromOrderId) || !sources.some((s) => s.id === l.fromOrderId));
  return {
    target: { ...target, lines: kept.map(stripFrom), mergedTables: [] },
    sources: restored,
  };
}

/**
 * Empty tables joined before anyone orders (併桌 on arrival). Each group lists table
 * ids, the first being the main table the order will belong to.
 */
export type TableGroups = string[][];

export function groupOf(groups: TableGroups, tableId: string): string[] | undefined {
  return groups.find((g) => g.includes(tableId));
}

/** Take a table out of whatever group it is in; groups left with one table disappear. */
export function leaveGroup(groups: TableGroups, tableId: string): TableGroups {
  return groups.map((g) => g.filter((id) => id !== tableId)).filter((g) => g.length > 1);
}

/** Join empty table `sourceId` onto `targetId` (and the group it is already in). */
export function joinGroups(groups: TableGroups, sourceId: string, targetId: string): TableGroups {
  if (sourceId === targetId) return groups;
  const rest = leaveGroup(groups, sourceId);
  const target = groupOf(rest, targetId);
  if (target) return rest.map((g) => (g === target ? [...g, sourceId] : g));
  return [...rest, [targetId, sourceId]];
}

/** 取消併桌 before ordering: break up the group `tableId` is in. */
export function removeGroup(groups: TableGroups, tableId: string): TableGroups {
  return groups.filter((g) => !g.includes(tableId));
}

/** Add tables to an order's 併桌 list, skipping any it already sits on. */
export function addJoinedTables(o: Order, tables: { id: string; name: string }[]): Order {
  const have = new Set(orderTables(o).map((t) => t.id));
  const extra: MergedTable[] = tables.filter((t) => !have.has(t.id)).map(({ id, name }) => ({ id, name }));
  return extra.length ? { ...o, mergedTables: [...(o.mergedTables ?? []), ...extra] } : o;
}

function stripFrom(l: OrderLine): OrderLine {
  const { fromOrderId: _from, ...rest } = l;
  return rest;
}

/**
 * 拆帳: take `picks` (line id → how many units) out of the lines.
 * Returns the lines paid now and the lines left on the table.
 */
export function splitLines(lines: OrderLine[], picks: Record<string, number>): { taken: OrderLine[]; left: OrderLine[] } {
  const taken: OrderLine[] = [];
  const left: OrderLine[] = [];
  for (const l of lines) {
    const n = Math.max(0, Math.min(l.qty, Math.floor(picks[l.id] ?? 0)));
    if (n === 0) left.push(l);
    else if (n === l.qty) taken.push(stripFrom(l));
    else {
      taken.push({ ...stripFrom(l), id: newId(), qty: n });
      left.push({ ...l, qty: l.qty - n });
    }
  }
  return { taken, left };
}

/** Floor names of a plan, in order; a plan without floors has one. */
export function floorsOf(plan: { floors?: string[] }): string[] {
  return plan.floors?.length ? plan.floors : ["1F"];
}

/** The floor a table or fixture is on (the first floor when not set). */
export function floorOf(item: { floor?: string }, floors: string[]): string {
  return item.floor && floors.includes(item.floor) ? item.floor : floors[0];
}
