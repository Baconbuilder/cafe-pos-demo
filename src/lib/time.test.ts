import { describe, expect, it } from "vitest";
import { addDays, businessDate, formatDateLabel, formatPeriodLabel, formatTime, periodRange, shiftPeriod, taipeiDate } from "./time";

// 2026-10-31 16:30 UTC = 2026-11-01 00:30 in Taipei (UTC+8)
const halfPastMidnightTaipei = Date.UTC(2026, 9, 31, 16, 30);

describe("Taiwan time helpers", () => {
  it("uses Taipei time regardless of the machine time zone", () => {
    expect(taipeiDate(halfPastMidnightTaipei)).toBe("2026-11-01");
    expect(formatTime(halfPastMidnightTaipei)).toBe("00:30");
  });

  it("counts orders before the cutoff toward the previous business day", () => {
    expect(businessDate(halfPastMidnightTaipei, 5)).toBe("2026-10-31");
    expect(businessDate(halfPastMidnightTaipei, 0)).toBe("2026-11-01");
  });

  it("adds days across month ends", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("labels dates with the weekday", () => {
    expect(formatDateLabel("2026-10-31")).toBe("10/31（六）");
  });
});

describe("report periods", () => {
  it("uses Monday–Sunday weeks", () => {
    expect(periodRange("week", "2026-11-27")).toEqual({ from: "2026-11-23", to: "2026-11-29" });
    expect(periodRange("week", "2026-11-29")).toEqual({ from: "2026-11-23", to: "2026-11-29" });
  });

  it("covers whole calendar months", () => {
    expect(periodRange("month", "2026-02-14")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodRange("month", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("steps by whole periods", () => {
    expect(shiftPeriod("week", "2026-11-27", -1)).toBe("2026-11-16");
    expect(shiftPeriod("month", "2026-01-31", 1)).toBe("2026-02-01");
    expect(shiftPeriod("day", "2026-11-27", 1)).toBe("2026-11-28");
  });

  it("labels periods", () => {
    expect(formatPeriodLabel("week", "2026-11-27")).toBe("11/23 – 11/29");
    expect(formatPeriodLabel("month", "2026-11-27")).toBe("2026 年 11 月");
  });
});
