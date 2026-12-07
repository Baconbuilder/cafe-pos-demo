import Dexie, { type Table } from "dexie";
import { newId } from "./id";
import { orderTotal } from "./order";
import { seedFloor, seedMenu, seedSettings } from "./seed";
import {
  addJoinedTables,
  joinGroups,
  leaveGroup,
  mergeOrders,
  moveTable,
  removeGroup,
  splitLines,
  unmergeOrders,
  type TableGroups,
} from "./tables";
import { businessDate } from "./time";
import type {
  ConfigDoc,
  ConfigKey,
  ConfigValueMap,
  MergedTable,
  Order,
  OrderLine,
  OrderType,
  Payment,
  ShopSettings,
  TableDef,
} from "./types";

/** `dirty` is 1 while a record has changes the server hasn't confirmed yet. */
export type LocalOrder = Order & { dirty: 0 | 1 };
export type LocalConfig = ConfigDoc & { dirty: 0 | 1 };

export interface MetaRow {
  key: string;
  value: unknown;
}

class PosDatabase extends Dexie {
  orders!: Table<LocalOrder, string>;
  config!: Table<LocalConfig, string>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super("cafe-pos-demo");
    this.version(1).stores({
      orders: "id, businessDate, status, tableId, dirty, updatedAt",
      config: "key, dirty",
      meta: "key",
    });
  }
}

export const db = new PosDatabase();

type Listener = () => void;
const changeListeners = new Set<Listener>();

/** Called after every local change, so the sync module can schedule an upload. */
export function onLocalChange(fn: Listener): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export function notifyChange() {
  // Run listeners outside any transaction we're in: they read other tables (e.g. the
  // sync queue counts config too), which a transaction on orders alone would refuse.
  for (const fn of changeListeners) Dexie.ignoreTransaction(fn);
}

/**
 * Put the bundled menu, floor plan and settings in place on first run. A copy that is still
 * the untouched seed (never edited here, never received from the server) is replaced by the
 * current seed, so an update to the bundled floor plan or menu reaches devices already set up.
 */
export async function ensureSeed(): Promise<void> {
  await db.transaction("rw", db.config, async () => {
    const seeds: { [K in ConfigKey]: ConfigValueMap[K] } = {
      menu: seedMenu,
      floor: seedFloor,
      settings: seedSettings,
    };
    for (const key of Object.keys(seeds) as ConfigKey[]) {
      const row = await db.config.get(key);
      if (!row || (row.updatedAt === 0 && !row.dirty && JSON.stringify(row.value) !== JSON.stringify(seeds[key]))) {
        // updatedAt 0: any copy from the server, or any local edit, wins over the seed.
        await db.config.put({ key, value: seeds[key], updatedAt: 0, dirty: 0 } as LocalConfig);
      }
    }
  });
}

export async function getConfig<K extends ConfigKey>(key: K): Promise<ConfigValueMap[K]> {
  const row = await db.config.get(key);
  if (row) return row.value as ConfigValueMap[K];
  return ({ menu: seedMenu, floor: seedFloor, settings: seedSettings } as ConfigValueMap)[key];
}

export async function saveConfig<K extends ConfigKey>(key: K, value: ConfigValueMap[K]): Promise<void> {
  const prev = await db.config.get(key);
  const updatedAt = Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1);
  await db.config.put({ key, value, updatedAt, dirty: 1 } as LocalConfig);
  notifyChange();
}

export async function getSettings(): Promise<ShopSettings> {
  return getConfig("settings");
}

/** Save changes to an order; recalculates the total and marks it for upload. */
export async function saveOrder(order: Order): Promise<LocalOrder> {
  const prev = await db.orders.get(order.id);
  const updatedAt = Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1);
  const next: LocalOrder = {
    ...order,
    total: orderTotal(order.lines),
    updatedAt,
    // Sample orders (see demo.ts) stay on this device and are never uploaded.
    dirty: order.id.startsWith("demo-") ? 0 : 1,
  };
  await db.orders.put(next);
  notifyChange();
  return next;
}

export async function updateOrder(id: string, change: (o: Order) => Order): Promise<LocalOrder | null> {
  const current = await db.orders.get(id);
  if (!current) return null;
  return saveOrder(change(stripLocal(current)));
}

/** Create a new order with the next daily number. Orders are only created once they have items. */
export async function createOrder(input: {
  type: OrderType;
  tableId: string | null;
  tableName: string | null;
  lines: OrderLine[];
  /** Tables joined before ordering; their waiting group is cleared once the order exists. */
  mergedTables?: MergedTable[];
}): Promise<LocalOrder> {
  const settings = await getSettings();
  const now = Date.now();
  const date = businessDate(now, settings.dayCutoffHour);
  return db.transaction("rw", db.orders, db.config, db.meta, async () => {
    const number = await nextNumber(date);
    if (input.mergedTables?.length && input.tableId) {
      await setTableGroups(removeGroup(await getTableGroups(), input.tableId));
    }
    const order: Order = {
      id: newId(now),
      businessDate: date,
      number,
      type: input.type,
      tableId: input.tableId,
      tableName: input.tableName,
      status: "open",
      lines: input.lines,
      total: orderTotal(input.lines),
      openedAt: now,
      updatedAt: now,
      ...(input.mergedTables?.length ? { mergedTables: input.mergedTables } : {}),
    };
    return saveOrder(order);
  });
}

async function nextNumber(date: string): Promise<number> {
  const sameDay = await db.orders.where("businessDate").equals(date).toArray();
  return sameDay.reduce((max, o) => Math.max(max, o.number), 0) + 1;
}

const GROUPS_KEY = "tableGroups";

/** Empty tables joined before ordering. Kept on this device only, until the first item is ordered. */
export async function getTableGroups(): Promise<TableGroups> {
  return getMeta<TableGroups>(GROUPS_KEY, []);
}

async function setTableGroups(groups: TableGroups): Promise<void> {
  await setMeta(GROUPS_KEY, groups);
}

/** 併桌 on arrival: join empty table `sourceId` onto `targetId`. */
export async function joinEmptyTables(sourceId: string, targetId: string): Promise<void> {
  await db.transaction("rw", db.meta, async () => {
    await setTableGroups(joinGroups(await getTableGroups(), sourceId, targetId));
  });
}

/** Drop tables that no longer exist (deleted in 設定 → 座位) from the waiting groups. */
export async function pruneTableGroups(tableIds: string[]): Promise<void> {
  const keep = new Set(tableIds);
  await db.transaction("rw", db.meta, async () => {
    let groups = await getTableGroups();
    for (const id of groups.flat()) if (!keep.has(id)) groups = leaveGroup(groups, id);
    await setTableGroups(groups);
  });
}

/** 取消併桌 before anyone ordered. */
export async function cancelTableGroup(tableId: string): Promise<void> {
  await db.transaction("rw", db.meta, async () => {
    await setTableGroups(removeGroup(await getTableGroups(), tableId));
  });
}

/** 併桌 onto guests who already ordered: the empty table joins their order. */
export async function joinTableToOrder(table: TableDef, orderId: string): Promise<void> {
  await db.transaction("rw", db.orders, db.meta, async () => {
    await setTableGroups(leaveGroup(await getTableGroups(), table.id));
    await updateOrder(orderId, (o) => addJoinedTables(o, [table]));
  });
}

/** 換桌 onto a group of joined empty tables: the order takes the whole group. */
export async function moveOrderToGroup(orderId: string, fromTableId: string, tables: TableDef[]): Promise<void> {
  if (tables.length === 0) return;
  await db.transaction("rw", db.orders, db.meta, async () => {
    await setTableGroups(removeGroup(await getTableGroups(), tables[0].id));
    await updateOrder(orderId, (o) => addJoinedTables(moveTable(o, fromTableId, tables[0]), tables.slice(1)));
  });
}

/** 換桌: move an open order (or one of its joined tables) to an empty table. */
export async function moveOrderTable(orderId: string, fromTableId: string, to: TableDef): Promise<void> {
  await db.transaction("rw", db.orders, async () => {
    await updateOrder(orderId, (o) => moveTable(o, fromTableId, to));
  });
}

/** 併桌: put everything from `sourceId` onto `targetId`'s order. */
export async function mergeTables(sourceId: string, targetId: string): Promise<void> {
  if (sourceId === targetId) return;
  await db.transaction("rw", db.orders, async () => {
    const [source, target] = await Promise.all([db.orders.get(sourceId), db.orders.get(targetId)]);
    if (!source || !target || source.status !== "open" || target.status !== "open") return;
    const result = mergeOrders(stripLocal(target), stripLocal(source));
    await saveOrder(result.source);
    await saveOrder(result.target);
  });
}

/** 取消併桌: send every joined table's items back to its own order. */
export async function unmergeTables(targetId: string): Promise<void> {
  await db.transaction("rw", db.orders, async () => {
    const target = await db.orders.get(targetId);
    if (!target?.mergedTables?.length) return;
    const ids = target.mergedTables.flatMap((m) => (m.orderId ? [m.orderId] : []));
    const sources = (await db.orders.bulkGet(ids)).filter((s): s is LocalOrder => Boolean(s && s.status === "merged"));
    const result = unmergeOrders(stripLocal(target), sources.map(stripLocal));
    for (const s of result.sources) await saveOrder(s);
    await saveOrder(result.target);
  });
}

/** Why an order that was left with no items got closed (see voidIfEmpty). */
export const EMPTY_VOID_REASON = "沒有品項";

/**
 * Close an open order whose items were all removed, so its table shows as free again.
 * Called when staff leave the order screen. It is kept (as void) because synced orders can't be deleted.
 */
export async function voidIfEmpty(orderId: string): Promise<void> {
  await db.transaction("rw", db.orders, async () => {
    const o = await db.orders.get(orderId);
    if (!o || o.status !== "open" || o.lines.length > 0) return;
    const now = Date.now();
    await saveOrder({ ...stripLocal(o), status: "void", voidReason: EMPTY_VOID_REASON, voidedAt: now, clearedAt: now });
  });
}

/**
 * 拆帳: pay for some of an order's items now. They become their own paid order
 * (same day and table, next number); the rest stays open on the table.
 */
export async function payPart(orderId: string, picks: Record<string, number>, payment: Payment): Promise<void> {
  await db.transaction("rw", db.orders, async () => {
    const current = await db.orders.get(orderId);
    if (!current || current.status !== "open") return;
    const order = stripLocal(current);
    const { taken, left } = splitLines(order.lines, picks);
    if (taken.length === 0) return;
    const now = Date.now();
    await saveOrder({
      id: newId(now),
      businessDate: order.businessDate,
      number: await nextNumber(order.businessDate),
      type: order.type,
      tableId: order.tableId,
      tableName: order.tableName,
      mergedTables: order.mergedTables?.length ? order.mergedTables : undefined,
      status: "paid",
      lines: taken,
      total: orderTotal(taken),
      openedAt: order.openedAt,
      updatedAt: now,
      paidAt: now,
      payment,
      clearedAt: now,
      splitFrom: order.id,
    });
    await saveOrder({ ...order, lines: left });
  });
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}

export function stripLocal<T extends { dirty: 0 | 1 }>(row: T): Omit<T, "dirty"> {
  const { dirty: _dirty, ...rest } = row;
  return rest;
}
