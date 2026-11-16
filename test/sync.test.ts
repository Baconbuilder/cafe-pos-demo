import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../worker/index";
import { createOrder, db, saveConfig, updateOrder, getConfig } from "../src/lib/db";
import { clearDevice, getSyncKey, getSyncStatus, restoreFromServer, setSyncKey, syncNow } from "../src/lib/sync";
import { seedMenu } from "../src/lib/seed";
import { createD1 } from "./d1-shim";
import { timingSafeEqual } from "node:crypto";

// Workers add crypto.subtle.timingSafeEqual; Node doesn't, so provide it for tests.
(crypto.subtle as unknown as Record<string, unknown>).timingSafeEqual ??= (a: ArrayBuffer, b: ArrayBuffer) =>
  timingSafeEqual(new Uint8Array(a), new Uint8Array(b));

// Runs the real Worker code against an in-memory SQLite database, so these
// tests cover the iPad → Worker → database round trip end to end.

const KEY = "test-key-123";
let d1: ReturnType<typeof createD1>;

function fetchVia(key = KEY): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(new URL(String(input), "https://pos.test"), init);
    return worker.fetch(req, { DB: d1 as never, POS_KEY: key });
  }) as typeof fetch;
}

const line = { id: "l1", itemId: "latte", name: "咖啡拿鐵", unitPrice: 170, qty: 1, options: [] };

beforeEach(async () => {
  d1 = createD1();
  await db.orders.clear();
  await db.config.clear();
  await db.meta.clear();
  await db.meta.put({ key: "syncKey", value: KEY });
});

describe("sync", () => {
  it("uploads new orders and marks them as sent", async () => {
    const o = await createOrder({ type: "dine_in", tableId: "A1", tableName: "A1", lines: [line] });
    expect((await db.orders.get(o.id))?.dirty).toBe(1);

    await syncNow(fetchVia());

    const rows = d1.raw.prepare("SELECT id, total, status FROM orders").all();
    expect(rows).toEqual([{ id: o.id, total: 170, status: "open" }]);
    expect((await db.orders.get(o.id))?.dirty).toBe(0);
    expect(getSyncStatus().pending).toBe(0);
  });

  it("uploads later edits and keeps the newest version on the server", async () => {
    const o = await createOrder({ type: "takeout", tableId: null, tableName: null, lines: [line] });
    await syncNow(fetchVia());
    await updateOrder(o.id, (x) => ({ ...x, status: "paid", payment: { method: "linepay" }, paidAt: Date.now() }));
    await syncNow(fetchVia());

    const row = d1.raw.prepare("SELECT status, payment_method FROM orders WHERE id = ?").get(o.id);
    expect(row).toEqual({ status: "paid", payment_method: "linepay" });
  });

  it("ignores an older copy arriving after a newer one", async () => {
    const o = await createOrder({ type: "takeout", tableId: null, tableName: null, lines: [line] });
    const stale = { ...(await db.orders.get(o.id))! };
    await updateOrder(o.id, (x) => ({ ...x, lines: [{ ...line, qty: 3 }] }));
    await syncNow(fetchVia());

    const res = await fetchVia()("/api/sync", {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ orders: [stale] }),
    });
    expect(res.status).toBe(200);
    const row = d1.raw.prepare("SELECT total FROM orders WHERE id = ?").get(o.id) as { total: number };
    expect(row.total).toBe(510);
  });

  it("restores orders and menu edits onto an empty device", async () => {
    const o = await createOrder({ type: "dine_in", tableId: "B1", tableName: "B1", lines: [line] });
    const menu = await getConfig("menu");
    await saveConfig("menu", { ...menu, items: menu.items.map((i) => (i.id === "latte" ? { ...i, price: 175 } : i)) });
    await syncNow(fetchVia());

    // Simulate a replacement iPad: wipe local data but keep the key.
    await db.orders.clear();
    await db.config.clear();
    await restoreFromServerWith(fetchVia());

    expect((await db.orders.get(o.id))?.tableName).toBe("B1");
    const restored = await getConfig("menu");
    expect(restored.items.find((i) => i.id === "latte")?.price).toBe(175);
  });

  it("reports a wrong key without losing pending orders", async () => {
    const o = await createOrder({ type: "takeout", tableId: null, tableName: null, lines: [line] });
    await syncNow(fetchVia("a-different-key"));
    expect(getSyncStatus().error).toBe("同步密鑰錯誤");
    expect((await db.orders.get(o.id))?.dirty).toBe(1);
  });

  it("does nothing until a key is set", async () => {
    await db.meta.clear();
    await createOrder({ type: "takeout", tableId: null, tableName: null, lines: [line] });
    await syncNow(fetchVia());
    expect(getSyncStatus().configured).toBe(false);
    expect(d1.raw.prepare("SELECT COUNT(*) AS n FROM orders").get()).toEqual({ n: 0 });
  });

  it("rejects requests without the key", async () => {
    const res = await fetchVia()("/api/pull", {});
    expect(res.status).toBe(401);
  });
});

async function restoreFromServerWith(f: typeof fetch) {
  await db.meta.put({ key: "pullCursor", value: "0:" });
  await syncNow(f);
}

// Keep the exported helpers referenced so unused-import checks stay quiet.
void restoreFromServer;
void setSyncKey;

describe("clear this device", () => {
  const offline = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;

  it("erases everything when no sync key is set", async () => {
    await db.meta.clear();
    await createOrder({ type: "takeout", tableId: null, tableName: null, lines: [line] });
    await saveConfig("settings", { shopName: "測試", dayCutoffHour: 0 });

    await clearDevice(offline);

    expect(await db.orders.count()).toBe(0);
    expect(await db.meta.count()).toBe(0);
    expect((await getConfig("settings")).shopName).toBe("Demo Cafe");
    expect(await getConfig("menu")).toEqual(seedMenu);
    expect(getSyncStatus().configured).toBe(false);
  });

  it("uploads unsent orders first, then erases the device and the key", async () => {
    const o = await createOrder({ type: "takeout", tableId: null, tableName: null, lines: [line] });

    await clearDevice(fetchVia());

    expect(d1.raw.prepare("SELECT id FROM orders").all()).toEqual([{ id: o.id }]);
    expect(await db.orders.count()).toBe(0);
    expect(await getSyncKey()).toBe("");
  });

  it("refuses while unsent orders can't be uploaded, and keeps everything", async () => {
    const o = await createOrder({ type: "takeout", tableId: null, tableName: null, lines: [line] });

    await expect(clearDevice(offline)).rejects.toThrow("尚未上傳");

    expect((await db.orders.get(o.id))?.dirty).toBe(1);
    expect(await getSyncKey()).toBe(KEY);
  });

  it("refuses when the key is wrong, and says why", async () => {
    await createOrder({ type: "takeout", tableId: null, tableName: null, lines: [line] });
    await expect(clearDevice(fetchVia("other-key"))).rejects.toThrow("同步密鑰錯誤");
    expect(await db.orders.count()).toBe(1);
  });

  it("gets everything back after entering the key and restoring", async () => {
    const o = await createOrder({ type: "dine_in", tableId: "A1", tableName: "A1", lines: [line] });
    await saveConfig("settings", { shopName: "測試咖啡", dayCutoffHour: 0 });
    await clearDevice(fetchVia());
    expect(await db.orders.count()).toBe(0);

    await db.meta.put({ key: "syncKey", value: KEY });
    await syncNow(fetchVia());

    expect((await db.orders.get(o.id))?.total).toBe(170);
    expect((await getConfig("settings")).shopName).toBe("測試咖啡");
  });
});
