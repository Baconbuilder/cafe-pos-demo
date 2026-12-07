import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import type { Route } from "../App";
import { DateNav } from "../components/DateNav";
import { Modal } from "../components/Modal";
import { VoidDialog } from "../components/VoidDialog";
import { db, updateOrder, type LocalOrder } from "../lib/db";
import { useConfig, useNow } from "../lib/hooks";
import { money } from "../lib/money";
import { lineTotal, optionsLabel } from "../lib/order";
import { tablesLabel } from "../lib/tables";
import { businessDate, formatTime } from "../lib/time";
import type { OrderStatus, PaymentMethod } from "../lib/types";

const STATUS_LABEL: Record<OrderStatus, string> = { open: "未結帳", paid: "已結帳", void: "作廢", merged: "已併桌" };
const METHOD_LABEL: Record<PaymentMethod, string> = { cash: "現金", linepay: "LINE Pay" };
type Filter = "all" | OrderStatus;

export function HistoryScreen({ go }: { go: (r: Route) => void }) {
  const settings = useConfig("settings");
  const now = useNow(60_000);
  const today = businessDate(now, settings.dayCutoffHour);
  // null = follow today, so the screen moves on by itself after the day changes
  // (and doesn't get stuck on the day computed before the settings finished loading).
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked ?? today;
  const setDate = (d: string) => setPicked(d === today ? null : d);
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Orders closed because every item was removed (see voidIfEmpty) were never real orders: hide them.
  const orders =
    useLiveQuery(
      () => db.orders.where("businessDate").equals(date).filter((o) => !(o.status === "void" && o.lines.length === 0)).toArray(),
      [date],
    ) ?? [];
  const shown = orders
    .filter((o) => filter === "all" || o.status === filter)
    .sort((a, b) => b.number - a.number);
  const selected = orders.find((o) => o.id === selectedId) ?? null;

  return (
    <div className="page">
      <div className="page-head">
        <h1>訂單紀錄</h1>
        <DateNav date={date} today={today} onChange={setDate} />
      </div>
      <div className="chips">
        {(["all", "paid", "open", "void"] as Filter[]).map((f) => (
          <button key={f} className={`chip ${filter === f ? "active" : ""}`} onClick={() => setFilter(f)}>
            {f === "all" ? `全部 ${orders.length}` : `${STATUS_LABEL[f]} ${orders.filter((o) => o.status === f).length}`}
          </button>
        ))}
      </div>

      <div className="panel">
        {shown.length === 0 && <p className="muted">沒有訂單</p>}
        {shown.map((o) => (
          <button key={o.id} className={`history-row status-${o.status}`} onClick={() => setSelectedId(o.id)}>
            <span className="strong">#{String(o.number).padStart(3, "0")}</span>
            <span>{formatTime(o.openedAt)}</span>
            <span>{o.type === "takeout" ? "外帶" : tablesLabel(o)}</span>
            <span className="muted ellipsis">{o.lines.map((l) => `${l.name}×${l.qty}`).join("、")}</span>
            <span>{o.payment ? METHOD_LABEL[o.payment.method] : ""}</span>
            <span className={`status-pill ${o.status}`}>{STATUS_LABEL[o.status]}</span>
            <span className="strong num">{money(o.total)}</span>
          </button>
        ))}
      </div>

      {selected && (
        <OrderDetail
          order={selected}
          numberOf={(id) => orders.find((o) => o.id === id)?.number ?? null}
          onClose={() => setSelectedId(null)}
          go={go}
        />
      )}
    </div>
  );
}

const no = (n: number | null) => (n === null ? "" : `#${String(n).padStart(3, "0")}`);

function OrderDetail(props: {
  order: LocalOrder;
  numberOf: (id: string) => number | null;
  onClose: () => void;
  go: (r: Route) => void;
}) {
  const { order, numberOf, onClose, go } = props;
  const [voiding, setVoiding] = useState(false);

  async function switchMethod() {
    if (!order.payment) return;
    const method: PaymentMethod = order.payment.method === "cash" ? "linepay" : "cash";
    await updateOrder(order.id, (o) => ({ ...o, payment: { method } }));
  }

  async function voidIt(reason: string) {
    const at = Date.now();
    await updateOrder(order.id, (o) => ({ ...o, status: "void", voidReason: reason, voidedAt: at, clearedAt: o.clearedAt ?? at }));
    setVoiding(false);
  }

  if (voiding) {
    return <VoidDialog paid={order.status === "paid"} onClose={() => setVoiding(false)} onConfirm={voidIt} />;
  }

  return (
    <Modal
      title={`#${String(order.number).padStart(3, "0")}・${order.type === "takeout" ? "外帶" : tablesLabel(order)}`}
      onClose={onClose}
      footer={
        <>
          {(order.status === "paid" || order.status === "open") && (
            <button className="btn btn-danger-ghost" onClick={() => setVoiding(true)}>
              {order.status === "paid" ? "作廢（退款）" : "作廢"}
            </button>
          )}
          {order.status === "paid" && order.payment && (
            <button className="btn" onClick={switchMethod}>
              改成{order.payment.method === "cash" ? " LINE Pay" : "現金"}
            </button>
          )}
          {order.status === "open" && (
            <button className="btn btn-primary" onClick={() => go({ name: "order", orderId: order.id })}>
              繼續點單／結帳
            </button>
          )}
        </>
      }
    >
      <div className="detail-meta muted small">
        開單 {formatTime(order.openedAt)}
        {order.paidAt ? `・結帳 ${formatTime(order.paidAt)}` : ""}
        {order.payment ? `・${METHOD_LABEL[order.payment.method]}` : ""}
        {order.payment?.received ? `・收 ${money(order.payment.received)}` : ""}
        ・{STATUS_LABEL[order.status]}
        {order.splitFrom ? `・從 ${no(numberOf(order.splitFrom)) || "另一張單"} 拆帳` : ""}
        {order.mergedInto ? `・品項已併到 ${no(numberOf(order.mergedInto)) || "另一張單"}` : ""}
      </div>
      {order.voidReason && <div className="banner bad">作廢原因：{order.voidReason}</div>}
      <table className="table">
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.id}>
              <td>
                {l.name}
                {(l.options.length > 0 || l.note) && (
                  <div className="muted small">{[optionsLabel(l.options), l.note].filter(Boolean).join("・")}</div>
                )}
              </td>
              <td className="num">×{l.qty}</td>
              <td className="num">
                {l.listPrice != null && <s className="line-was">{money(l.listPrice * l.qty)}</s>}{" "}
                {money(lineTotal(l))}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>合計</td>
            <td />
            <td className="num strong">{money(order.total)}</td>
          </tr>
        </tfoot>
      </table>
    </Modal>
  );
}
