import { describe, expect, it } from "vitest";
import { Timezone } from "./schemas";
import { effectiveTimezone, formatDateAr, today, yearsBetween } from "./dates";

describe("dates", () => {
  it("counts whole years", () => {
    expect(yearsBetween("2018-12-05", "2026-12-04")).toBe(7);
    expect(yearsBetween("2018-12-04", "2026-12-04")).toBe(8);
    expect(yearsBetween("2030-01-01", "2026-12-04")).toBe(0);
  });
});

describe("today(timezone)", () => {
  // 22:30 UTC on 4 Dec = 01:30 on 5 Dec in Riyadh (UTC+3).
  const lateUtc = new Date("2026-12-04T22:30:00Z");

  it("uses the zone's calendar date, not UTC", () => {
    expect(today("Asia/Riyadh", lateUtc)).toBe("2026-12-05");
    expect(today("UTC", lateUtc)).toBe("2026-12-04");
    expect(today("America/New_York", lateUtc)).toBe("2026-12-04");
  });

  it("is independent of the machine's own zone", () => {
    // Same instant, same answer whatever process.env.TZ is.
    const instant = new Date("2026-12-04T21:00:00Z"); // 00:00 Riyadh
    expect(today("Asia/Riyadh", instant)).toBe("2026-12-05");
    expect(today("Asia/Riyadh", new Date(instant.getTime() - 1))).toBe(
      "2026-12-04",
    );
  });

  it("branch zone overrides the school's; null inherits", () => {
    const school = { timezone: "Asia/Riyadh" };
    expect(effectiveTimezone(school, { timezone: null })).toBe("Asia/Riyadh");
    expect(effectiveTimezone(school, { timezone: "Africa/Khartoum" })).toBe(
      "Africa/Khartoum",
    );
    expect(effectiveTimezone(school)).toBe("Asia/Riyadh");
  });

  it("schema rejects unknown zones", () => {
    expect(Timezone.safeParse("Asia/Riyadh").success).toBe(true);
    expect(Timezone.safeParse("Mars/Olympus").success).toBe(false);
  });
});

describe("formatDateAr", () => {
  it("reads the calendar date in Arabic with Latin digits", () => {
    expect(formatDateAr("2026-12-03")).toBe("الخميس 3 ديسمبر 2026");
    expect(formatDateAr("2027-01-01")).toBe("الجمعة 1 يناير 2027");
  });
});
