import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { ordersToCsv } from "../lib/csv";
import { db } from "../lib/db";
import { downloadText } from "../lib/download";
import { useConfig, useNow } from "../lib/hooks";
import { money } from "../lib/money";
import { buildReport, type DayReport } from "../lib/report";
import {
  addDays,
  businessDate,
  datesBetween,
  formatDateLabel,
  formatPeriodLabel,
  periodRange,
  shiftPeriod,
  weekdayIndex,
  WEEKDAY_SHORT,
  type Period,
} from "../lib/time";

const PERIODS: { id: Period; label: string; unit: string }[] = [
  { id: "day", label: "日", unit: "天" },
  { id: "week", label: "週", unit: "週" },
  { id: "month", label: "月", unit: "月" },
];

export function ReportScreen() {
  const settings = useConfig("settings");
  const now = useNow(60_000);
  const today = businessDate(now, settings.dayCutoffHour);
  const [period, setPeriod] = useState<Period>("day");
  // null = follow today, so the screen moves on by itself after the day changes.
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked ?? today;
  const go = (d: string) => setPicked(d >= today ? null : d);

  const { from, to } = periodRange(period, date);
  const isCurrent = from <= today && today <= to;
  // Compare with the same stretch of the previous period: for a week in progress, Mon–today
  // against last Mon–same weekday; for a day, the same weekday last week.
  const prev = previousRange(period, from, isCurrent ? today : to);

  const data = useLiveQuery(async () => {
    const [cur, before] = await Promise.all([
      db.orders.where("businessDate").between(from, to, true, true).toArray(),
      db.orders.where("businessDate").between(prev.from, prev.to, true, true).toArray(),
    ]);
    return { cur: buildReport(cur), before: buildReport(before) };
  }, [from, to, prev.from, prev.to]);
  const r = data?.cur ?? buildReport([]);
  const p = data?.before ?? buildReport([]);
  const unit = PERIODS.find((x) => x.id === period)!.unit;
  const vs = period === "day" ? `比上週${WEEKDAY_SHORT[weekdayIndex(date)]}` : `比上${unit}${isCurrent ? "同期" : ""}`;

  return (
    <div className="page report">
      <div className="page-head report-head">
        <h1>報表</h1>
        <div className="seg period-seg" role="tablist" aria-label="報表期間">
          {PERIODS.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={period === x.id}
              className={`seg-btn ${period === x.id ? "active" : ""}`}
              onClick={() => setPeriod(x.id)}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>

      <div className="period-nav">
        <button className="btn" onClick={() => go(shiftPeriod(period, date, -1))} aria-label={`前一${unit}`}>
          ‹
        </button>
        <label className="date-label">
          <span>
            {formatPeriodLabel(period, date)}
            {isCurrent && <span className="muted">{period === "day" ? " 今天" : period === "week" ? " 本週" : " 本月"}</span>}
          </span>
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && go(e.target.value)} />
        </label>
        <button className="btn" disabled={isCurrent} onClick={() => go(shiftPeriod(period, date, 1))} aria-label={`後一${unit}`}>
          ›
        </button>
        {!isCurrent && (
          <button className="btn btn-ghost" onClick={() => setPicked(null)}>
            回{period === "day" ? "今天" : period === "week" ? "本週" : "本月"}
          </button>
        )}
      </div>

      {r.openCount > 0 && (
        <div className="banner warn">
          還有 {r.openCount} 張未結帳的單（{money(r.openAmount)}），不計入營業額。
        </div>
      )}

      {r.paidCount > 0 && <p className="report-summary">{summary(r, period)}</p>}

      <div className="cards">
        <Card label="營業額" value={money(r.revenue)} big delta={change(r.revenue, p.revenue)} vs={vs} />
        <Card label="已結帳單數" value={`${r.paidCount} 單`} sub={`內用 ${r.dineInCount}・外帶 ${r.takeoutCount}`} delta={change(r.paidCount, p.paidCount)} vs={vs} />
        <Card label="平均客單" value={money(r.averageTicket)} delta={change(r.averageTicket, p.averageTicket)} vs={vs} />
        <Card label="現金" value={money(r.byMethod.cash.amount)} sub={`${r.byMethod.cash.count} 單${period === "day" ? "・抽屜應有現金" : ""}`} />
        <Card label="LINE Pay" value={money(r.byMethod.linepay.amount)} sub={`${r.byMethod.linepay.count} 單`} />
        <Card label="折扣" value={money(r.discountAmount)} sub={r.discountCount ? `${r.discountCount} 份改價` : "無"} />
        <Card label="作廢" value={`${r.voidCount} 單`} sub={r.voidCount ? money(r.voidAmount) : "無"} />
      </div>

      <div className="report-cols">
        <section className="panel">
          {period === "day" ? (
            <HourChart r={r} title="各時段營業額" />
          ) : (
            <DayChart r={r} from={from} to={to} today={today} period={period} onPick={(d) => { setPeriod("day"); go(d); }} />
          )}
        </section>

        <section className="panel">
          <TopItems r={r} />
        </section>

        <section className="panel">
          <Pairs r={r} />
        </section>

        {period !== "day" && (
          <section className="panel">
            <HourChart r={r} title="各時段（整段期間合計）" />
            {period === "month" && <WeekdayChart r={r} />}
          </section>
        )}

        <section className="panel">
          <ExportBox key={`${from}-${to}`} from={from} to={to > today ? today : to} today={today} />
        </section>
      </div>
    </div>
  );
}

function previousRange(period: Period, from: string, until: string): { from: string; to: string } {
  if (period === "day") return { from: addDays(from, -7), to: addDays(from, -7) };
  const elapsed = datesBetween(from, until).length - 1;
  const prevFrom = shiftPeriod(period, from, -1);
  const prevEnd = periodRange(period, prevFrom).to;
  const to = addDays(prevFrom, elapsed);
  return { from: prevFrom, to: to < prevEnd ? to : prevEnd };
}

/** Relative change, or null when there's nothing to compare with. */
function change(now: number, before: number): number | null {
  if (!before) return null;
  return (now - before) / before;
}

/** One plain sentence with the period's headline facts. */
function summary(r: DayReport, period: Period): string {
  const top = [...r.items].sort((a, b) => b.qty - a.qty)[0];
  const peak = [...r.byHour].sort((a, b) => b.count - a.count || b.amount - a.amount)[0];
  const parts: string[] = [];
  if (top) parts.push(`最熱賣是 ${top.name}（${top.qty} 份）`);
  if (peak) parts.push(`最忙的時段是 ${hh(peak.hour)}–${hh(peak.hour + 1)}`);
  if (period !== "day") {
    const days = Object.entries(r.byDate).sort((a, b) => b[1].amount - a[1].amount)[0];
    if (days) parts.push(`最好的一天是 ${formatDateLabel(days[0])}（${money(days[1].amount)}）`);
  }
  if (r.pairs[0]) parts.push(`${r.pairs[0].a} 常和 ${r.pairs[0].b} 一起點`);
  return parts.join("，") + "。";
}

const hh = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

function Card(props: { label: string; value: string; sub?: string; big?: boolean; delta?: number | null; vs?: string }) {
  const { label, value, sub, big, delta, vs } = props;
  return (
    <div className={`card ${big ? "card-big" : ""}`}>
      <span className="card-label">{label}</span>
      <span className="card-value">{value}</span>
      {sub && <span className="card-sub">{sub}</span>}
      {delta != null && (
        <span className={`card-delta ${delta > 0.005 ? "up" : delta < -0.005 ? "down" : ""}`}>
          {delta > 0.005 ? "▲" : delta < -0.005 ? "▼" : "＝"} {Math.abs(Math.round(delta * 100))}%
          <span className="card-delta-vs"> {vs}</span>
        </span>
      )}
    </div>
  );
}

/** Revenue per day as columns; tap a day to open its daily report. */
function DayChart(props: { r: DayReport; from: string; to: string; today: string; period: Period; onPick: (d: string) => void }) {
  const { r, from, to, today, period, onPick } = props;
  const days = datesBetween(from, to);
  const max = Math.max(1, ...days.map((d) => r.byDate[d]?.amount ?? 0));
  const best = days.reduce((b, d) => ((r.byDate[d]?.amount ?? 0) > (r.byDate[b]?.amount ?? 0) ? d : b), days[0]);
  return (
    <>
      <h2>每日營業額</h2>
      <div className={`col-chart ${period === "month" ? "dense" : ""}`}>
        {days.map((d) => {
          const v = r.byDate[d]?.amount ?? 0;
          const future = d > today;
          return (
            <button key={d} className={`col ${d === today ? "is-today" : ""}`} disabled={future} onClick={() => onPick(d)} aria-label={`${formatDateLabel(d)} ${money(v)}`}>
              <span className="col-value">{v && (period === "week" || d === best) ? shortMoney(v) : ""}</span>
              <span className="col-track">
                <span className={`col-bar ${d === best && v > 0 ? "best" : ""}`} style={{ height: `${(v / max) * 100}%` }} />
              </span>
              <span className="col-label">
                {period === "week" ? WEEKDAY_SHORT[weekdayIndex(d)] : Number(d.slice(8, 10)) % 5 === 1 || d === to ? Number(d.slice(8, 10)) : ""}
              </span>
            </button>
          );
        })}
      </div>
      <p className="muted small">點一天看當天的報表。</p>
    </>
  );
}

function HourChart({ r, title }: { r: DayReport; title: string }) {
  const max = Math.max(1, ...r.byHour.map((h) => h.amount));
  return (
    <>
      <h2>{title}</h2>
      {r.byHour.length === 0 ? (
        <p className="muted">沒有資料</p>
      ) : (
        <div className="hours">
          {r.byHour.map((h) => (
            <div key={h.hour} className="hour-row">
              <span className="hour-label">{hh(h.hour)}</span>
              <span className="hour-bar-track">
                <span className="hour-bar" style={{ width: `${(h.amount / max) * 100}%` }} />
              </span>
              <span className="hour-val">
                {money(h.amount)}
                <span className="muted small">・{h.count}單</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function WeekdayChart({ r }: { r: DayReport }) {
  // Average per weekday over the days that had sales, so a month with five Fridays isn't favoured.
  const sums = WEEKDAY_SHORT.map(() => ({ amount: 0, days: 0 }));
  for (const [d, v] of Object.entries(r.byDate)) {
    const w = sums[weekdayIndex(d)];
    w.amount += v.amount;
    w.days++;
  }
  const avg = sums.map((s) => (s.days ? Math.round(s.amount / s.days) : 0));
  const max = Math.max(1, ...avg);
  return (
    <>
      <h2 className="mt">星期幾比較好（平均每天）</h2>
      <div className="hours">
        {avg.map((v, i) => (
          <div key={i} className="hour-row">
            <span className="hour-label">週{WEEKDAY_SHORT[i]}</span>
            <span className="hour-bar-track">
              <span className="hour-bar" style={{ width: `${(v / max) * 100}%` }} />
            </span>
            <span className="hour-val">{v ? money(v) : "—"}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function TopItems({ r }: { r: DayReport }) {
  const [all, setAll] = useState(false);
  const [by, setBy] = useState<"qty" | "amount">("qty");
  const sorted = [...r.items].sort((a, b) => (by === "qty" ? b.qty - a.qty || b.amount - a.amount : b.amount - a.amount || b.qty - a.qty));
  const shown = all ? sorted : sorted.slice(0, 8);
  const max = Math.max(1, ...sorted.map((i) => (by === "qty" ? i.qty : i.amount)));
  const total = sorted.reduce((s, i) => s + i.amount, 0) || 1;
  return (
    <>
      <div className="panel-head">
        <h2>熱銷品項</h2>
        <div className="seg seg-small">
          <button className={`seg-btn ${by === "qty" ? "active" : ""}`} onClick={() => setBy("qty")}>份數</button>
          <button className={`seg-btn ${by === "amount" ? "active" : ""}`} onClick={() => setBy("amount")}>金額</button>
        </div>
      </div>
      {sorted.length === 0 ? (
        <p className="muted">這段期間沒有已結帳的單。</p>
      ) : (
        <ol className="rank">
          {shown.map((i, n) => (
            <li key={i.name} className="rank-row">
              <span className="rank-n">{n + 1}</span>
              <span className="rank-main">
                <span className="rank-name">{i.name}</span>
                <span className="rank-track">
                  <span className="rank-bar" style={{ width: `${((by === "qty" ? i.qty : i.amount) / max) * 100}%` }} />
                </span>
              </span>
              <span className="rank-val">
                <strong>{by === "qty" ? `${i.qty} 份` : money(i.amount)}</strong>
                <span className="muted small">{by === "qty" ? money(i.amount) : `佔 ${Math.round((i.amount / total) * 100)}%`}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {sorted.length > 8 && (
        <button className="btn btn-ghost" onClick={() => setAll(!all)}>
          {all ? "只看前 8 名" : `顯示全部 ${sorted.length} 項`}
        </button>
      )}
    </>
  );
}

function Pairs({ r }: { r: DayReport }) {
  return (
    <>
      <h2>常一起點</h2>
      {r.pairs.length === 0 ? (
        <p className="muted">還看不出來：同樣兩樣東西至少要被一起點 2 次才會列出。</p>
      ) : (
        <>
          <ul className="pairs">
            {r.pairs.slice(0, 6).map((p) => (
              <li key={`${p.a}+${p.b}`} className="pair-row">
                <span className="pair-names">
                  {p.a} <span className="pair-plus">＋</span> {p.b}
                </span>
                <strong className="pair-count">{p.count} 單</strong>
                <span className="pair-sub muted small">
                  點 {p.a} 的客人，{Math.round(p.ofA * 100)}% 也點了 {p.b}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">可以拿來做套餐或推薦：客人點了左邊的，順口問一句右邊的。</p>
        </>
      )}
    </>
  );
}

function shortMoney(v: number): string {
  return v >= 10_000 ? "$" + `${(v / 1000).toFixed(v >= 100_000 ? 0 : 1)}k` : money(v);
}

function ExportBox({ from: initialFrom, to: initialTo, today }: { from: string; to: string; today: string }) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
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
