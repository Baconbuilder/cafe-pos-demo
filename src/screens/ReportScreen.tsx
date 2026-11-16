import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { DateNav } from "../components/DateNav";
import { ordersToCsv } from "../lib/csv";
import { db } from "../lib/db";
import { downloadText } from "../lib/download";
import { useConfig, useNow } from "../lib/hooks";
import { money } from "../lib/money";
import { buildReport } from "../lib/report";
import { addDays, businessDate } from "../lib/time";

export function ReportScreen() {
  const settings = useConfig("settings");
  const now = useNow(60_000);
  const today = businessDate(now, settings.dayCutoffHour);
  // null = follow today, so the screen moves on by itself after the day changes
  // (and doesn't get stuck on the day computed before the settings finished loading).
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked ?? today;
  const setDate = (d: string) => setPicked(d === today ? null : d);
  const orders = useLiveQuery(() => db.orders.where("businessDate").equals(date).toArray(), [date]) ?? [];
  const r = buildReport(orders);
  const maxHour = Math.max(1, ...r.byHour.map((h) => h.amount));

  return (
    <div className="page">
      <div className="page-head">
        <h1>報表</h1>
        <DateNav date={date} today={today} onChange={setDate} />
      </div>

      {r.openCount > 0 && (
        <div className="banner warn">
          還有 {r.openCount} 張未結帳的單（{money(r.openAmount)}），不計入營業額。
        </div>
      )}

      <div className="cards">
        <Card label="營業額" value={money(r.revenue)} big />
        <Card label="已結帳單數" value={`${r.paidCount} 單`} sub={`內用 ${r.dineInCount}・外帶 ${r.takeoutCount}`} />
        <Card label="平均客單" value={money(r.averageTicket)} />
        <Card label="現金" value={money(r.byMethod.cash.amount)} sub={`${r.byMethod.cash.count} 單・抽屜應有現金`} />
        <Card label="LINE Pay" value={money(r.byMethod.linepay.amount)} sub={`${r.byMethod.linepay.count} 單`} />
        <Card label="折扣" value={money(r.discountAmount)} sub={r.discountCount ? `${r.discountCount} 份改價` : "無"} />
        <Card label="作廢" value={`${r.voidCount} 單`} sub={r.voidCount ? money(r.voidAmount) : "無"} />
      </div>

      <div className="report-cols">
        <section className="panel">
          <h2>品項銷售</h2>
          {r.items.length === 0 ? (
            <p className="muted">這天沒有已結帳的單。</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>品項</th>
                  <th className="num">數量</th>
                  <th className="num">金額</th>
                </tr>
              </thead>
              <tbody>
                {r.items.map((i) => (
                  <tr key={i.name}>
                    <td>{i.name}</td>
                    <td className="num">{i.qty}</td>
                    <td className="num">{money(i.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel">
          <h2>各時段營業額</h2>
          {r.byHour.length === 0 ? (
            <p className="muted">沒有資料</p>
          ) : (
            <div className="hours">
              {r.byHour.map((h) => (
                <div key={h.hour} className="hour-row">
                  <span className="hour-label">{String(h.hour).padStart(2, "0")}:00</span>
                  <span className="hour-bar-track">
                    <span className="hour-bar" style={{ width: `${(h.amount / maxHour) * 100}%` }} />
                  </span>
                  <span className="hour-val">
                    {money(h.amount)}
                    <span className="muted small">・{h.count}單</span>
                  </span>
                </div>
              ))}
            </div>
          )}
          <ExportBox key={today} today={today} />
        </section>
      </div>
    </div>
  );
}

function Card({ label, value, sub, big }: { label: string; value: string; sub?: string; big?: boolean }) {
  return (
    <div className={`card ${big ? "card-big" : ""}`}>
      <span className="card-label">{label}</span>
      <span className="card-value">{value}</span>
      {sub && <span className="card-sub">{sub}</span>}
    </div>
  );
}

function ExportBox({ today }: { today: string }) {
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);

  async function exportCsv() {
    setBusy(true);
    try {
      const orders = await db.orders.where("businessDate").between(from, to, true, true).toArray();
      await downloadText(`orders_${from}_${to}.csv`, ordersToCsv(orders));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="export">
      <h2>匯出 CSV</h2>
      <div className="export-row">
        <input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <span>到</span>
        <input className="input" type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
        <button className="btn btn-primary" disabled={busy || !from || !to} onClick={exportCsv}>
          匯出
        </button>
      </div>
      <p className="muted small">每個品項一行，可用 Excel 或 Google 試算表開啟。</p>
    </div>
  );
}
