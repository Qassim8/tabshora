import { describe, expect, it } from "vitest";
import {
  matchesMonthFilter,
  monthBounds,
  monthDue,
  monthFilterCounts,
  monthRow,
  sortMonthRows,
} from "./monthCollection";
import type { MonthCollectionRow, ScheduleLine } from "./schemas";

const line = (dueDate: string, amountMinor: number): ScheduleLine => ({
  dueDate,
  amountMinor,
  label: "دفعة",
});

describe("monthBounds", () => {
  it("is the first and last day of the month, leap years included", () => {
    expect(monthBounds("2026-12-20")).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(monthBounds("2028-02-10")).toEqual({
      from: "2028-02-01",
      to: "2028-02-29",
    });
    expect(monthBounds("2027-02-01").to).toBe("2027-02-28");
  });
});

describe("monthDue", () => {
  const lines = [
    line("2026-10-01", 100),
    line("2026-11-01", 100),
    line("2026-12-25", 100),
    line("2027-01-15", 100),
  ];

  it("counts late as expected up to today minus paid, cumulatively", () => {
    const d = monthDue(lines, 400, 150, "2026-12-20");
    expect(d.lateMinor).toBe(50);
    expect(d.oldestLateDate).toBe("2026-11-01");
    expect(d.thisMonthMinor).toBe(100);
    expect(d.nextDueDate).toBe("2026-12-25");
    expect(d.dueThisMonth).toBe(true);
  });

  it("is not late when paid ahead, and the next month does not count", () => {
    const d = monthDue(lines, 400, 200, "2026-12-20");
    expect(d.lateMinor).toBe(0);
    expect(d.oldestLateDate).toBeNull();
    expect(d.thisMonthMinor).toBe(100);
    const none = monthDue(lines, 400, 300, "2026-12-20");
    expect(none.thisMonthMinor).toBe(0);
    expect(none.dueThisMonth).toBe(false);
  });

  it("a payment date of today is late until it is paid", () => {
    const d = monthDue([line("2026-12-20", 100)], 100, 0, "2026-12-20");
    expect(d.lateMinor).toBe(100);
    expect(d.oldestLateDate).toBe("2026-12-20");
  });
});

const facts = (over: Partial<Parameters<typeof monthRow>[0]> = {}) => ({
  familyAccountId: "f1",
  currency: "SAR",
  guardianName: "علي",
  guardianPhone: "+966500000001",
  childrenCount: 2,
  due: {
    lateMinor: 0,
    thisMonthMinor: 0,
    oldestLateDate: null,
    nextDueDate: null,
    dueThisMonth: false,
  },
  lastReminderAt: null,
  lastReminderByName: null,
  ...over,
});

describe("monthRow", () => {
  it("is null when nothing is owed now", () => {
    expect(monthRow(facts())).toBeNull();
  });

  it("asks for the late amount when there is one, else what falls due this month", () => {
    const late = monthRow(
      facts({
        due: {
          lateMinor: 70,
          thisMonthMinor: 100,
          oldestLateDate: "2026-11-01",
          nextDueDate: "2026-12-25",
          dueThisMonth: true,
        },
      }),
    );
    expect(late?.askMinor).toBe(70);
    expect(late?.late).toBe(true);
    const soon = monthRow(
      facts({
        due: {
          lateMinor: 0,
          thisMonthMinor: 100,
          oldestLateDate: null,
          nextDueDate: "2026-12-25",
          dueThisMonth: true,
        },
      }),
    );
    expect(soon?.askMinor).toBe(100);
    expect(soon?.late).toBe(false);
  });
});

const row = (over: Partial<MonthCollectionRow>): MonthCollectionRow => ({
  key: "k",
  familyAccountId: "f",
  guardianName: "أ",
  guardianPhone: "+966500000001",
  childrenCount: 1,
  currency: "SAR",
  askMinor: 100,
  late: false,
  lateMinor: 0,
  thisMonthMinor: 100,
  oldestLateDate: null,
  nextDueDate: "2026-12-25",
  dueThisMonth: true,
  lastReminderAt: null,
  lastReminderByName: null,
  ...over,
});

describe("sorting and filters", () => {
  it("puts the longest overdue first, then who falls due soonest, then by name", () => {
    const rows = [
      row({ key: "soon-b", guardianName: "ب", nextDueDate: "2026-12-28" }),
      row({
        key: "late-new",
        late: true,
        oldestLateDate: "2026-12-10",
        guardianName: "ج",
      }),
      row({ key: "soon-a", guardianName: "أ", nextDueDate: "2026-12-28" }),
      row({
        key: "late-old",
        late: true,
        oldestLateDate: "2026-09-01",
        guardianName: "د",
      }),
      row({ key: "soon-early", guardianName: "هـ", nextDueDate: "2026-12-22" }),
    ];
    expect(sortMonthRows(rows).map((r) => r.key)).toEqual([
      "late-old",
      "late-new",
      "soon-early",
      "soon-a",
      "soon-b",
    ]);
  });

  it("filters: this month = a payment date this month, late, all", () => {
    const rows = [
      row({ key: "a", late: true, dueThisMonth: false }),
      row({ key: "b", late: false, dueThisMonth: true }),
      row({ key: "c", late: true, dueThisMonth: true }),
    ];
    const keys = (f: "month" | "late" | "all") =>
      rows.filter((r) => matchesMonthFilter(r, f)).map((r) => r.key);
    expect(keys("month")).toEqual(["b", "c"]);
    expect(keys("late")).toEqual(["a", "c"]);
    expect(keys("all")).toEqual(["a", "b", "c"]);
    expect(monthFilterCounts(rows)).toEqual({ month: 2, late: 2, all: 3 });
  });
});
