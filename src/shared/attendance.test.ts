import { describe, expect, it } from "vitest";
import {
  attendanceDateProblem,
  attendanceDayOf,
  attendanceRate,
  besideAttendanceDay,
  editNeedsReason,
  isAttendanceDay,
  sheetProblem,
} from "./attendance";

const year = { startDate: "2026-09-01", endDate: "2027-06-30" };

describe("the attendance day", () => {
  it("is every day but Friday", () => {
    expect(isAttendanceDay("2026-12-04")).toBe(false);
    expect(isAttendanceDay("2026-12-05")).toBe(true);
    expect(besideAttendanceDay("2026-12-03", 1)).toBe("2026-12-05");
    expect(besideAttendanceDay("2026-12-05", -1)).toBe("2026-12-03");
  });

  it("opens on today, or on the last school day of the year before it", () => {
    expect(attendanceDayOf("2026-12-02", year)).toBe("2026-12-02");
    expect(attendanceDayOf("2026-12-04", year)).toBe("2026-12-03");
    expect(attendanceDayOf("2027-08-10", year)).toBe("2027-06-30");
    expect(attendanceDayOf("2026-08-01", year)).toBe("2026-09-01");
  });

  it("refuses the future, Friday, and days outside the year", () => {
    expect(attendanceDateProblem("2026-12-02", "2026-12-02", year)).toBeNull();
    expect(attendanceDateProblem("2026-12-03", "2026-12-02", year)).toMatch(/بعد اليوم/);
    expect(attendanceDateProblem("2026-12-04", "2026-12-05", year)).toMatch(/الجمعة/);
    expect(attendanceDateProblem("2026-08-31", "2026-12-05", year)).toMatch(/خارج العام/);
  });

  it("asks why only for an earlier day", () => {
    expect(editNeedsReason("2026-12-02", "2026-12-02")).toBe(false);
    expect(editNeedsReason("2026-12-01", "2026-12-02")).toBe(true);
  });
});

describe("the sheet", () => {
  const list = new Set(["a", "b"]);
  it("holds every student of the section once", () => {
    const of = (...ids: string[]) => ids.map((enrollmentId) => ({ enrollmentId }));
    expect(sheetProblem(list, of("a", "b"))).toBeNull();
    expect(sheetProblem(list, of("a", "a"))).toMatch(/مرتين/);
    expect(sheetProblem(list, of("a", "x"))).toMatch(/غير مسجل/);
    expect(sheetProblem(list, of("a"))).toMatch(/تغيّرت/);
  });

  it("counts whoever came, late or not, and has no rate for nobody", () => {
    expect(attendanceRate({ present: 17, late: 1, absent: 1, excused: 1 })).toBe(90);
    expect(attendanceRate({ present: 2, late: 0, absent: 1, excused: 0 })).toBe(66.7);
    expect(attendanceRate({ present: 0, late: 0, absent: 0, excused: 0 })).toBeNull();
  });
});
