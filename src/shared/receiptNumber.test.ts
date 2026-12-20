import { describe, expect, it } from "vitest";
import {
  counterKey,
  formatReceiptNumber,
  receiptYearOf,
  yearCode,
} from "./receiptNumber";

const y2526 = { id: "y1", startDate: "2025-09-01", endDate: "2026-06-30" };
const y2627 = { id: "y2", startDate: "2026-09-01", endDate: "2027-06-30" };
const years = [y2627, y2526];

describe("receipt number by school year (DEC-039)", () => {
  it("a date inside a year takes that year", () => {
    expect(receiptYearOf(years, "2026-09-01")?.id).toBe("y2");
    expect(receiptYearOf(years, "2027-06-30")?.id).toBe("y2");
    expect(receiptYearOf(years, "2026-06-30")?.id).toBe("y1");
  });
  it("a date between two years (holiday) takes the nearest year before it", () => {
    expect(receiptYearOf(years, "2026-07-15")?.id).toBe("y1");
    expect(receiptYearOf(years, "2026-08-31")?.id).toBe("y1");
  });
  it("a date after the last year takes the last year", () => {
    expect(receiptYearOf(years, "2027-08-01")?.id).toBe("y2");
  });
  it("a date before the first year takes the first year; no years at all, none", () => {
    expect(receiptYearOf(years, "2025-08-31")?.id).toBe("y1");
    expect(receiptYearOf([], "2026-01-01")).toBeNull();
  });
  it("overlapping years: the one that started last", () => {
    const over = { id: "y3", startDate: "2026-06-01", endDate: "2027-05-31" };
    expect(receiptYearOf([y2526, over], "2026-06-15")?.id).toBe("y3");
  });
  it("the code is the start and end years, two digits each", () => {
    expect(yearCode(y2627)).toBe("2627");
    expect(yearCode(y2526)).toBe("2526");
    expect(yearCode({ startDate: "2099-09-01", endDate: "2100-06-30" })).toBe("9900");
    // A year inside one calendar year reads as start/start+1.
    expect(yearCode({ startDate: "2026-01-05", endDate: "2026-12-20" })).toBe("2627");
  });
  it("formats branch, year code and six digits", () => {
    expect(formatReceiptNumber("MAIN", y2627, 1)).toBe("RCPT-MAIN-2627-000001");
    expect(formatReceiptNumber("RYD", y2526, 123456)).toBe("RCPT-RYD-2526-123456");
  });
  it("the counter key joins branch and year", () => {
    expect(counterKey("b", "y")).toBe("b/y");
  });
});
