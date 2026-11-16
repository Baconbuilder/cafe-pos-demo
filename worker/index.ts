/**
 * Cloudflare Worker: a small sync API in front of the D1 database.
 * The app itself is served as static assets; only /api/* reaches this code.
 *
 *   GET  /api/health         no auth, for checking the deployment
 *   POST /api/sync           upload changed orders and config documents
 *   GET  /api/pull?cursor=   download everything changed after the cursor
 *
 * Every /api call except health needs `Authorization: Bearer <POS_KEY>`,
 * where POS_KEY is a Worker secret (`npx wrangler secret put POS_KEY`).
 */

export interface Env {
  DB: D1Database;
  POS_KEY?: string;
}

const MAX_ORDERS_PER_SYNC = 200;
const MAX_BODY_BYTES = 2_000_000;
const PULL_PAGE_SIZE = 500;

interface OrderDoc {
  id: string;
  businessDate: string;
  number: number;
  status: string;
  total: number;
  payment?: { method?: string } | null;
  openedAt: number;
  paidAt?: number | null;
  updatedAt: number;
}

interface ConfigDoc {
  key: string;
  updatedAt: number;
  value: unknown;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/health") {
        return json({ ok: true, configured: Boolean(env.POS_KEY) });
      }
      if (!url.pathname.startsWith("/api/")) {
        return new Response("Not found", { status: 404 });
      }
      if (!env.POS_KEY) {
        return json({ error: "POS_KEY secret is not set on the server" }, 500);
      }
      if (!(await isAuthorized(request, env.POS_KEY))) {
        return json({ error: "unauthorized" }, 401);
      }
      if (url.pathname === "/api/sync" && request.method === "POST") {
        return await handleSync(request, env);
      }
      if (url.pathname === "/api/pull" && request.method === "GET") {
        return await handlePull(url, env);
      }
      return json({ error: "not found" }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: "server error" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

async function handleSync(request: Request, env: Env): Promise<Response> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY_BYTES) return json({ error: "body too large" }, 413);

  let body: { orders?: unknown; config?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  const orders = Array.isArray(body.orders) ? body.orders : [];
  const config = Array.isArray(body.config) ? body.config : [];
  if (orders.length > MAX_ORDERS_PER_SYNC) {
    return json({ error: `at most ${MAX_ORDERS_PER_SYNC} orders per request` }, 413);
  }
  const validOrders = orders.filter(isOrderDoc);
  const validConfig = config.filter(isConfigDoc);
  if (validOrders.length !== orders.length || validConfig.length !== config.length) {
    return json({ error: "invalid document" }, 400);
  }

  const now = Date.now();
  const statements: D1PreparedStatement[] = [];
  for (const o of validOrders) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO orders (id, business_date, number, status, total, payment_method,
           opened_at, paid_at, updated_at, received_at, data)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(id) DO UPDATE SET
           business_date = excluded.business_date, number = excluded.number,
           status = excluded.status, total = excluded.total,
           payment_method = excluded.payment_method, opened_at = excluded.opened_at,
           paid_at = excluded.paid_at, updated_at = excluded.updated_at,
           received_at = excluded.received_at, data = excluded.data
         WHERE excluded.updated_at > orders.updated_at`,
      ).bind(
        o.id,
        o.businessDate,
        o.number,
        o.status,
        Math.round(o.total),
        o.payment?.method ?? null,
        o.openedAt,
        o.paidAt ?? null,
        o.updatedAt,
        now,
        JSON.stringify(o),
      ),
    );
  }
  for (const c of validConfig) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO config (key, updated_at, received_at, data) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(key) DO UPDATE SET
           updated_at = excluded.updated_at, received_at = excluded.received_at, data = excluded.data
         WHERE excluded.updated_at > config.updated_at`,
      ).bind(c.key, c.updatedAt, now, JSON.stringify(c)),
    );
  }
  if (statements.length > 0) await env.DB.batch(statements);
  return json({ ok: true, orders: validOrders.length, config: validConfig.length, serverTime: now });
}

/** Cursor format: "<received_at>:<id>", so pages never skip rows that share a timestamp. */
async function handlePull(url: URL, env: Env): Promise<Response> {
  const raw = url.searchParams.get("cursor") ?? "0:";
  const sep = raw.indexOf(":");
  const sinceTs = Number(sep === -1 ? raw : raw.slice(0, sep)) || 0;
  const sinceId = sep === -1 ? "" : raw.slice(sep + 1);

  const rows = await env.DB.prepare(
    `SELECT id, received_at, data FROM orders
     WHERE received_at > ?1 OR (received_at = ?1 AND id > ?2)
     ORDER BY received_at, id LIMIT ?3`,
  )
    .bind(sinceTs, sinceId, PULL_PAGE_SIZE)
    .all<{ id: string; received_at: number; data: string }>();

  const orderRows = rows.results ?? [];
  const last = orderRows.at(-1);
  const cursor = last ? `${last.received_at}:${last.id}` : raw;

  const configRows = await env.DB.prepare(`SELECT data FROM config`).all<{ data: string }>();

  return json({
    orders: orderRows.map((r) => JSON.parse(r.data)),
    config: (configRows.results ?? []).map((r) => JSON.parse(r.data)),
    cursor,
    more: orderRows.length === PULL_PAGE_SIZE,
  });
}

function isOrderDoc(v: unknown): v is OrderDoc {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === "string" && o.id.length > 0 && o.id.length <= 64 &&
    typeof o.businessDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.businessDate) &&
    typeof o.number === "number" &&
    typeof o.status === "string" &&
    typeof o.total === "number" && Number.isFinite(o.total) &&
    typeof o.openedAt === "number" &&
    typeof o.updatedAt === "number"
  );
}

function isConfigDoc(v: unknown): v is ConfigDoc {
  if (!v || typeof v !== "object") return false;
  const c = v as Record<string, unknown>;
  return (
    typeof c.key === "string" && ["menu", "floor", "settings"].includes(c.key) &&
    typeof c.updatedAt === "number" && "value" in c
  );
}

async function isAuthorized(request: Request, key: string): Promise<boolean> {
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!given) return false;
  // Hash both sides so the comparison is constant-time regardless of length.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(key)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
