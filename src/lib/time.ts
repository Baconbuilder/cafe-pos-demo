// All dates and times are shown in Taiwan time, whatever the device clock zone is.
export const TIME_ZONE = "Asia/Taipei";

const partsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function parts(ms: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of partsFormatter.formatToParts(new Date(ms))) out[p.type] = p.value;
  return out;
}

/** Calendar date (YYYY-MM-DD) in Taiwan time. */
export function taipeiDate(ms: number): string {
  const p = parts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Hour of day (0-23) in Taiwan time. */
export function taipeiHour(ms: number): number {
  return Number(parts(ms).hour);
}

/** HH:MM in Taiwan time. */
export function formatTime(ms: number): string {
  const p = parts(ms);
  return `${p.hour}:${p.minute}`;
}

/** Orders taken before the cutoff hour (e.g. 01:30 with cutoff 5) belong to the previous day. */
export function businessDate(ms: number, cutoffHour: number): string {
  return taipeiDate(ms - cutoffHour * 3_600_000);
}

/** Shift a YYYY-MM-DD string by whole days. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function minutesSince(ms: number, now: number): number {
  return Math.max(0, Math.floor((now - ms) / 60_000));
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** e.g. "10/31（五）" */
export function formatDateLabel(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEKDAYS[d.getUTCDay()]}）`;
}

export type Period = "day" | "week" | "month";

/** Day of week, 0 = Monday … 6 = Sunday (weeks start on Monday). */
export function weekdayIndex(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** First and last business date of the day, week (Mon–Sun) or month containing `date`. */
export function periodRange(period: Period, date: string): { from: string; to: string } {
  if (period === "day") return { from: date, to: date };
  if (period === "week") {
    const from = addDays(date, -weekdayIndex(date));
    return { from, to: addDays(from, 6) };
  }
  const from = `${date.slice(0, 7)}-01`;
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return { from, to: d.toISOString().slice(0, 10) };
}

/** A date in the period `n` periods before (negative) or after `date`'s. */
export function shiftPeriod(period: Period, date: string, n: number): string {
  if (period === "day") return addDays(date, n);
  if (period === "week") return addDays(periodRange("week", date).from, 7 * n);
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

/** Every date from `from` to `to`, inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** e.g. "11/27（五）", "11/23 – 11/29", "2026 年 11 月" */
export function formatPeriodLabel(period: Period, date: string): string {
  if (period === "day") return formatDateLabel(date);
  const { from, to } = periodRange(period, date);
  if (period === "week") {
    const md = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;
    return `${md(from)} – ${md(to)}`;
  }
  return `${from.slice(0, 4)} 年 ${Number(from.slice(5, 7))} 月`;
}

export const WEEKDAY_SHORT = ["一", "二", "三", "四", "五", "六", "日"];
