import { db, ensureSeed, getMeta, onLocalChange, setMeta, stripLocal, type LocalConfig, type LocalOrder } from "./db";
import type { ConfigDoc, Order } from "./types";

// Uploads local changes to the Worker and downloads anything newer.
// Everything is saved on the iPad first, so the till never waits for this.

export interface SyncStatus {
  configured: boolean;
  syncing: boolean;
  online: boolean;
  pending: number;
  lastSyncAt: number | null;
  error: string | null;
}

const PUSH_BATCH = 100;
const DEBOUNCE_MS = 1500;
const INTERVAL_MS = 30_000;

let status: SyncStatus = {
  configured: false,
  syncing: false,
  online: typeof navigator === "undefined" || navigator.onLine !== false,
  pending: 0,
  lastSyncAt: null,
  error: null,
};
const listeners = new Set<(s: SyncStatus) => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  for (const fn of listeners) fn(status);
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function subscribeSync(fn: (s: SyncStatus) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function getSyncKey(): Promise<string> {
  return getMeta("syncKey", "");
}

export async function setSyncKey(key: string): Promise<void> {
  await setMeta("syncKey", key.trim());
  setStatus({ configured: Boolean(key.trim()), error: null });
  void syncNow();
}

async function countPending(): Promise<number> {
  const [o, c] = await Promise.all([
    db.orders.where("dirty").equals(1).count(),
    db.config.where("dirty").equals(1).count(),
  ]);
  return o + c;
}

async function refreshPending() {
  setStatus({ pending: await countPending() });
}

type Fetch = typeof fetch;

async function api(fetchFn: Fetch, key: string, path: string, init?: RequestInit) {
  const res = await fetchFn(`/api${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
  });
  if (res.status === 401) throw new Error("同步密鑰錯誤");
  if (!res.ok) throw new Error(`伺服器錯誤 ${res.status}`);
  return res.json();
}

/** Mark records clean only if they weren't edited again while the upload was in flight. */
async function markClean(orders: LocalOrder[], config: LocalConfig[]) {
  await db.transaction("rw", db.orders, db.config, async () => {
    for (const sent of orders) {
      const now = await db.orders.get(sent.id);
      if (now && now.updatedAt === sent.updatedAt) await db.orders.update(sent.id, { dirty: 0 });
    }
    for (const sent of config) {
      const now = await db.config.get(sent.key);
      if (now && now.updatedAt === sent.updatedAt) await db.config.update(sent.key, { dirty: 0 });
    }
  });
}

/** Apply documents from the server. Local unsent edits always win; otherwise newer wins. */
export async function mergeRemote(orders: Order[], config: ConfigDoc[]): Promise<void> {
  await db.transaction("rw", db.orders, db.config, async () => {
    for (const remote of orders) {
      const local = await db.orders.get(remote.id);
      if (!local || (!local.dirty && remote.updatedAt > local.updatedAt)) {
        await db.orders.put({ ...remote, dirty: 0 });
      }
    }
    for (const remote of config) {
      const local = await db.config.get(remote.key);
      if (!local || (!local.dirty && remote.updatedAt > local.updatedAt)) {
        await db.config.put({ ...remote, dirty: 0 } as LocalConfig);
      }
    }
  });
}

let running: Promise<void> | null = null;
/** True while this device is being cleared, so no sync can write data back mid-way. */
let paused = false;

/** Upload pending changes, then download changes from the server. Safe to call often. */
export function syncNow(fetchFn: Fetch = fetch.bind(globalThis)): Promise<void> {
  if (paused) return Promise.resolve();
  if (running) return running;
  running = doSync(fetchFn).finally(() => {
    running = null;
  });
  return running;
}

async function doSync(fetchFn: Fetch): Promise<void> {
  const key = await getSyncKey();
  setStatus({ configured: Boolean(key) });
  await refreshPending();
  if (!key) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    setStatus({ online: false });
    return;
  }
  setStatus({ syncing: true });
  try {
    // Upload in batches.
    const dirtyConfig = await db.config.where("dirty").equals(1).toArray();
    let dirtyOrders = await db.orders.where("dirty").equals(1).limit(PUSH_BATCH).toArray();
    let first = true;
    for (let round = 0; round < 50 && (first || dirtyOrders.length > 0); round++) {
      const config = first ? dirtyConfig : [];
      if (dirtyOrders.length || config.length) {
        await api(fetchFn, key, "/sync", {
          method: "POST",
          body: JSON.stringify({
            orders: dirtyOrders.map(stripLocal),
            config: config.map(stripLocal),
          }),
        });
        await markClean(dirtyOrders, config);
      }
      first = false;
      if (dirtyOrders.length < PUSH_BATCH) break;
      dirtyOrders = await db.orders.where("dirty").equals(1).limit(PUSH_BATCH).toArray();
    }

    // Download anything newer (another device, or a restore).
    let cursor = await getMeta("pullCursor", "0:");
    for (let page = 0; page < 100; page++) {
      const res = (await api(fetchFn, key, `/pull?cursor=${encodeURIComponent(cursor)}`)) as {
        orders: Order[];
        config: ConfigDoc[];
        cursor: string;
        more: boolean;
      };
      await mergeRemote(res.orders, res.config);
      cursor = res.cursor;
      await setMeta("pullCursor", cursor);
      if (!res.more) break;
    }
    setStatus({ online: true, error: null, lastSyncAt: Date.now() });
  } catch (err) {
    const offline = err instanceof TypeError; // fetch() network failure
    setStatus({ online: !offline, error: offline ? null : (err as Error).message });
  } finally {
    setStatus({ syncing: false });
    await refreshPending();
  }
}

/** Download every order again from the start (e.g. on a replacement iPad). */
export async function restoreFromServer(): Promise<void> {
  // A sync already running would save its own cursor afterwards and undo the reset.
  if (running) await running;
  await setMeta("pullCursor", "0:");
  await syncNow();
}

/**
 * Erase this device: orders, menu, floor plan, settings and the sync key.
 * The cloud copy is never touched. If a sync key is set, unsent changes are uploaded
 * first, and nothing is erased while any are still waiting (e.g. offline).
 * Throws with a message for staff if it can't clear safely.
 */
export async function clearDevice(fetchFn: Fetch = fetch.bind(globalThis)): Promise<void> {
  if (await getSyncKey()) {
    if ((await countPending()) > 0) await syncNow(fetchFn);
    const left = await countPending();
    if (left > 0) {
      const why = status.error ?? "目前沒有網路";
      throw new Error(`還有 ${left} 筆變更尚未上傳到雲端（${why}）。請按「立即同步」，成功後再清除。`);
    }
  }
  paused = true;
  if (timer) clearTimeout(timer);
  try {
    if (running) await running.catch(() => undefined);
    // A sync might have started just before the pause; check again.
    if ((await getSyncKey()) && (await countPending()) > 0) {
      throw new Error("剛好有新的變更還沒上傳，請再按一次清除。");
    }
    await db.transaction("rw", db.orders, db.config, db.meta, async () => {
      await db.orders.clear();
      await db.config.clear();
      await db.meta.clear();
    });
    await ensureSeed();
  } finally {
    paused = false;
  }
  setStatus({ configured: false, pending: 0, lastSyncAt: null, error: null });
}

let timer: ReturnType<typeof setTimeout> | null = null;

export function requestSync() {
  void refreshPending();
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), DEBOUNCE_MS);
}

/** Start background syncing: after each change, every 30 s, and when the connection returns. */
export function startSync() {
  onLocalChange(requestSync);
  window.addEventListener("online", () => {
    setStatus({ online: true });
    void syncNow();
  });
  window.addEventListener("offline", () => setStatus({ online: false }));
  setInterval(() => void syncNow(), INTERVAL_MS);
  void syncNow();
}
