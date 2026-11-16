import { describe, expect, it } from "vitest";
import { addDays, businessDate, formatDateLabel, formatTime, taipeiDate } from "./time";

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
