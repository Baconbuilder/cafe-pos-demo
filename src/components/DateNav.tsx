import { addDays, formatDateLabel } from "../lib/time";

export function DateNav({ date, today, onChange }: { date: string; today: string; onChange: (d: string) => void }) {
  return (
    <div className="date-nav">
      <button className="btn" onClick={() => onChange(addDays(date, -1))} aria-label="前一天">
        ‹
      </button>
      <label className="date-label">
        <span>{formatDateLabel(date)}{date === today ? " 今天" : ""}</span>
        <input type="date" value={date} max={today} onChange={(e) => e.target.value && onChange(e.target.value)} />
      </label>
      <button className="btn" disabled={date >= today} onClick={() => onChange(addDays(date, 1))} aria-label="後一天">
        ›
      </button>
      {date !== today && (
        <button className="btn btn-ghost" onClick={() => onChange(today)}>
          回今天
        </button>
      )}
    </div>
  );
}
