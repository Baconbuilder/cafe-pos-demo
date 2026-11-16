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
