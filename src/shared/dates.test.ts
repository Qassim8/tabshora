import { describe, expect, it } from "vitest";
import { localToday, yearsBetween } from "./dates";

describe("dates", () => {
  it("counts whole years", () => {
    expect(yearsBetween("2018-12-05", "2026-12-04")).toBe(7);
    expect(yearsBetween("2018-12-04", "2026-12-04")).toBe(8);
    expect(yearsBetween("2030-01-01", "2026-12-04")).toBe(0);
  });
  it("formats the local date without UTC shift", () => {
    expect(localToday(new Date(2026, 11, 4, 23, 59))).toBe("2026-12-04");
  });
});
