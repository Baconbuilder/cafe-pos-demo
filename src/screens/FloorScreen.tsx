import { useLiveQuery } from "dexie-react-hooks";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Route } from "../App";
import { FloorSwitch, useCurrentFloor } from "../components/FloorSwitch";
import { Modal } from "../components/Modal";
import {
  db,
  getTableGroups,
  joinEmptyTables,
  joinTableToOrder,
  mergeTables,
  moveOrderTable,
  moveOrderToGroup,
  type LocalOrder,
} from "../lib/db";
import { useConfig, useNow } from "../lib/hooks";
import { money } from "../lib/money";
import { isActiveOnTable, itemCount } from "../lib/order";
import { floorOf, floorsOf, groupOf, orderTables, tablesLabel } from "../lib/tables";
import { businessDate, formatTime, minutesSince } from "../lib/time";
import type { TableDef } from "../lib/types";

export function FloorScreen({ go }: { go: (r: Route) => void }) {
  const floor = useConfig("floor");
  const settings = useConfig("settings");
  const now = useNow(30_000);
  const today = businessDate(now, settings.dayCutoffHour);

  const active = useLiveQuery(async () => {
    const open = await db.orders.where("status").equals("open").toArray();
    const paidToday = await db.orders
      .where("businessDate")
      .equals(today)
      .filter((o) => o.status === "paid")
      .toArray();
    return { open, paidToday };
  }, [today]);

  const openOrders = active?.open ?? [];
  const paidToday = active?.paidToday ?? [];
  // Which open order sits on each table (a joined order sits on several).
  const byTable = new Map<string, LocalOrder>();
  for (const o of openOrders) {
    if (!isActiveOnTable(o)) continue;
    for (const t of orderTables(o)) byTable.set(t.id, o);
  }
  // Empty tables joined before ordering.
  const groups = useLiveQuery(() => getTableGroups(), []) ?? [];
  const tableById = new Map(floor.tables.map((t) => [t.id, t]));
  const waitingGroup = (id: string) => (byTable.has(id) ? undefined : groupOf(groups, id));
  const groupTables = (g: string[]) => g.map((id) => tableById.get(id)).filter((t): t is TableDef => Boolean(t));

  const floors = floorsOf(floor);
  const [currentFloor, setCurrentFloor] = useCurrentFloor(floors);
  const shownTables = floor.tables.filter((t) => floorOf(t, floors) === currentFloor);
  const shownFixtures = (floor.fixtures ?? []).filter((f) => floorOf(f, floors) === currentFloor);
  const busyByFloor: Record<string, number> = {};
  for (const t of floor.tables) if (byTable.has(t.id)) busyByFloor[floorOf(t, floors)] = (busyByFloor[floorOf(t, floors)] ?? 0) + 1;

  const openTakeout = openOrders.filter((o) => o.type === "takeout").sort((a, b) => a.number - b.number);
  const revenueToday = paidToday.reduce((s, o) => s + o.total, 0);

  function tapTable(t: TableDef) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const open = byTable.get(t.id);
    if (open) return go({ name: "order", orderId: open.id });
    const group = waitingGroup(t.id);
    if (group) {
      const [main, ...rest] = groupTables(group);
      return go({
        name: "order",
        orderId: null,
        draft: { type: "dine_in", tableId: main.id, tableName: main.name, joined: rest.map(({ id, name }) => ({ id, name })) },
      });
    }
    go({ name: "order", orderId: null, draft: { type: "dine_in", tableId: t.id, tableName: t.name } });
  }

  // Hold a table and drag it:
  //  - an empty table onto another table joins them (併桌, e.g. a group arriving);
  //  - a table with guests onto an empty table moves them (換桌);
  //  - a table with guests onto another with guests joins the two orders (after asking).
  const [drag, setDrag] = useState<{
    fromId: string;
    name: string;
    hasOrder: boolean;
    x: number;
    y: number;
    overId: string | null;
  } | null>(null);
  const [mergeAsk, setMergeAsk] = useState<{ source: LocalOrder; target: LocalOrder; fromName: string; toName: string } | null>(null);
  const suppressClick = useRef(false);

  function tableUnder(x: number, y: number): string | null {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-table-id]");
    return el?.dataset.tableId ?? null;
  }

  function startHold(e: ReactPointerEvent, t: TableDef) {
    // A finger drag ends without a click, so forget any earlier drag on each new touch.
    suppressClick.current = false;
    const order = byTable.get(t.id);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let dragging = false;
    const timer = setTimeout(() => {
      dragging = true;
      suppressClick.current = true;
      setDrag({ fromId: t.id, name: t.name, hasOrder: Boolean(order), x: x0, y: y0, overId: null });
    }, 350);
    const move = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) stop();
        return;
      }
      ev.preventDefault();
      const overId = tableUnder(ev.clientX, ev.clientY);
      setDrag((d) => d && { ...d, x: ev.clientX, y: ev.clientY, overId });
    };
    const up = (ev: PointerEvent) => {
      stop();
      if (dragging) drop(order, t, tableUnder(ev.clientX, ev.clientY));
    };
    const cancel = () => {
      stop();
      setDrag(null);
    };
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  }

  function drop(order: LocalOrder | undefined, from: TableDef, overId: string | null) {
    setDrag(null);
    if (!overId || overId === from.id) return;
    const to = tableById.get(overId);
    if (!to) return;
    const there = byTable.get(to.id);
    if (!order) {
      // An empty table joins the table it was dropped on.
      if (there) void joinTableToOrder(from, there.id);
      else void joinEmptyTables(from.id, to.id);
      return;
    }
    if (there) {
      if (there.id !== order.id) {
        setMergeAsk({ source: order, target: there, fromName: tablesLabel(order), toName: tablesLabel(there) });
      }
      return;
    }
    const group = waitingGroup(to.id);
    if (group) void moveOrderToGroup(order.id, from.id, groupTables(group));
    else void moveOrderTable(order.id, from.id, to);
  }

  return (
    <div className="floor-screen">
      <section className="floor-wrap">
        <div className="floor">
          <FloorSwitch floors={floors} current={currentFloor} onChange={setCurrentFloor} busy={busyByFloor} />
          {shownTables.length === 0 && (
            <div className="floor-empty">
              <strong>{currentFloor} 還沒有桌子</strong>
              <span>開放後到 設定 → 座位 加桌子</span>
            </div>
          )}
          {shownFixtures.map((f) => (
            <div key={f.id} className="floor-fixture" style={{ left: `${f.x}%`, top: `${f.y}%`, width: `${f.w}%`, height: `${f.h}%` }}>
              {f.name}
            </div>
          ))}
          {shownTables.map((t) => {
            const order = byTable.get(t.id);
            const group = waitingGroup(t.id);
            const others = order
              ? orderTables(order).filter((x) => x.id !== t.id)
              : group
                ? groupTables(group).filter((x) => x.id !== t.id)
                : [];
            const over = drag && drag.overId === t.id && drag.fromId !== t.id;
            return (
              <button
                key={t.id}
                data-table-id={t.id}
                className={[
                  "table-tile",
                  t.shape,
                  order ? "is-open" : group ? "is-joined" : "",
                  drag?.fromId === t.id ? "drag-source" : "",
                  over ? (order || !drag.hasOrder ? "drop-merge" : "drop-move") : "",
                ].join(" ")}
                style={{ left: `${t.x}%`, top: `${t.y}%` }}
                onClick={() => tapTable(t)}
                onPointerDown={(e) => startHold(e, t)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <span className="table-name">{t.name}</span>
                {others.length > 0 ? (
                  <span className="table-seats table-joined">併{others.map((x) => x.name).join("")}</span>
                ) : (
                  <span className="table-seats">{t.seats}人</span>
                )}
                {order ? (
                  <span className="table-info">
                    <span className="table-min">{minutesSince(order.openedAt, now)} 分</span>
                    <span className="table-total">{money(order.total)}</span>
                  </span>
                ) : (
                  <span className="table-plus">＋</span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <aside className="floor-side">
        <button
          className="btn btn-primary btn-xl"
          onClick={() => go({ name: "order", orderId: null, draft: { type: "takeout", tableId: null, tableName: null } })}
        >
          ＋ 外帶
        </button>

        <div className="side-block">
          <h3>未結帳外帶</h3>
          {openTakeout.length === 0 && <p className="muted">沒有</p>}
          {openTakeout.map((o) => (
            <button key={o.id} className="list-row" onClick={() => go({ name: "order", orderId: o.id })}>
              <span>#{String(o.number).padStart(3, "0")}</span>
              <span className="muted">{formatTime(o.openedAt)}・{itemCount(o.lines)} 項</span>
              <span className="strong">{money(o.total)}</span>
            </button>
          ))}
        </div>

        <div className="side-block">
          <h3>今日</h3>
          <div className="stat-line">
            <span>營業額</span>
            <span className="strong">{money(revenueToday)}</span>
          </div>
          <div className="stat-line">
            <span>已結帳</span>
            <span>{paidToday.length} 單</span>
          </div>
          <div className="stat-line">
            <span>未結帳</span>
            <span>{openOrders.length} 單</span>
          </div>
        </div>

        <div className="legend">
          <span><i className="swatch is-open" />未結帳</span>
          <span>按住空桌拖到另一桌＝併桌</span>
          <span>按住有客人的桌拖到空桌＝換桌</span>
        </div>
      </aside>

      {drag && (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>
          {drag.name}
        </div>
      )}

      {mergeAsk && (
        <Modal
          title="併桌"
          onClose={() => setMergeAsk(null)}
          footer={
            <>
              <button className="btn" onClick={() => setMergeAsk(null)}>
                取消
              </button>
              <button
                className="btn btn-primary btn-lg"
                onClick={() => {
                  void mergeTables(mergeAsk.source.id, mergeAsk.target.id);
                  setMergeAsk(null);
                }}
              >
                併桌
              </button>
            </>
          }
        >
          <p>
            把 <strong>{mergeAsk.fromName}</strong>（{itemCount(mergeAsk.source.lines)} 項・{money(mergeAsk.source.total)}）
            併入 <strong>{mergeAsk.toName}</strong>，一起點單和結帳？
          </p>
          <p className="muted small">之後可在點單畫面按「取消併桌」，各桌的品項會回到原本的桌。</p>
        </Modal>
      )}
    </div>
  );
}
