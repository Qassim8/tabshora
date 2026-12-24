import { describe, expect, it } from "vitest";
import {
  homeProfile,
  moneyFigures,
  sameDaysLastMonth,
  studentFigures,
  type PlacementFact,
} from "./dashboard";
import type { LedgerFact } from "./journal";
import { SYSTEM_ROLES } from "./roles";
import type { Grant } from "./schemas";

const grantsOf = (key: string): Grant[] =>
  (SYSTEM_ROLES.find((r) => r.key === key)?.grants ?? []).flatMap(
    ([resource, actions]) =>
      actions.map((action) => ({
        resource,
        action,
        scopeType: "school" as const,
        scopeId: null,
      })),
  );

describe("whose home", () => {
  it.each([
    ["owner", "management"],
    ["general_manager", "management"],
    ["branch_manager", "management"],
    ["accountant", "finance"],
    ["finance_affairs", "finance"],
    ["student_affairs", "students"],
    ["teacher", "attendance"],
    ["transport_supervisor", "basic"],
    ["hr", "basic"],
  ])("%s gets the %s home", (role, home) => {
    expect(homeProfile(grantsOf(role))).toBe(home);
  });
});

describe("money", () => {
  const fact = (over: Partial<LedgerFact>): LedgerFact => ({
    currency: "SAR",
    kind: "payment",
    direction: "in",
    method: "cash",
    amountMinor: 100,
    occurredOn: "2027-03-30",
    category: null,
    ...over,
  });

  it("compares with the same days of the month before, however short it was", () => {
    expect(sameDaysLastMonth("2027-03-30")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(sameDaysLastMonth("2027-01-10")).toEqual({ from: "2026-12-01", to: "2026-12-10" });
  });

  it("takes cancellations and refunds away, and the net is collected less spent", () => {
    const [f] = moneyFigures({
      today: "2027-03-30",
      currencies: ["SAR"],
      due: [
        { currency: "SAR", dueMinor: 900, arrearsMinor: 50 },
        { currency: "USD", dueMinor: 7, arrearsMinor: 7 },
      ],
      facts: [
        fact({ amountMinor: 1000 }),
        fact({ amountMinor: 300, occurredOn: "2027-03-02", method: "bank_transfer" }),
        fact({ amountMinor: 200, kind: "payment_reversal", direction: "out" }),
        fact({ amountMinor: 70, occurredOn: "2027-02-11" }),
        fact({ amountMinor: 250, kind: "expense", direction: "out", category: { id: "c", name: "إيجار" } }),
      ],
    });
    expect(f).toMatchObject({
      todayMinor: 800,
      monthMinor: 1100,
      lastMonthMinor: 70,
      dueMinor: 900,
      arrearsMinor: 50,
      spentMinor: 250,
      netMinor: 850,
      methods: [
        { method: "cash", amountMinor: 800 },
        { method: "bank_transfer", amountMinor: 300 },
      ],
      expenses: [{ name: "إيجار", amountMinor: 250, percent: 100 }],
    });
    expect(f?.daily).toHaveLength(14);
    expect(f?.daily.at(-1)).toEqual({ date: "2027-03-30", amountMinor: 800 });
    expect(f?.monthly.at(-1)).toEqual({ month: "2027-03", collectedMinor: 1100, spentMinor: 250 });
  });
});

describe("students", () => {
  const place = (over: Partial<PlacementFact>): PlacementFact => ({
    studentId: crypto.randomUUID(),
    gender: "male",
    gradeId: "g1",
    active: true,
    withdrawn: false,
    startDate: "2026-09-01",
    endDate: null,
    returning: true,
    ...over,
  });

  it("counts a student once through a transfer, and a withdrawn one apart", () => {
    const f = studentFigures({
      today: "2026-11-15",
      year: { startDate: "2026-09-01", endDate: "2027-06-30" },
      sections: 3,
      grades: [
        { id: "g1", name: "الأول" },
        { id: "g2", name: "الثاني" },
        { id: "g3", name: "الثالث" },
      ],
      placements: [
        place({ studentId: "moved", active: false, endDate: "2026-10-09" }),
        place({ studentId: "moved", gradeId: "g2", startDate: "2026-10-10" }),
        place({ studentId: "left", active: false, withdrawn: true, endDate: "2026-10-20" }),
        place({ studentId: "new", gender: "female", returning: false, startDate: "2026-11-01" }),
      ],
    });
    expect(f).toMatchObject({ active: 2, boys: 1, girls: 1, fresh: 1, withdrawn: 1, sections: 3 });
    expect(f.byMonth).toEqual([
      { month: "2026-09", count: 2 },
      { month: "2026-10", count: 1 },
      { month: "2026-11", count: 2 },
    ]);
    expect(f.byGrade).toEqual([
      { gradeId: "g1", name: "الأول", boys: 0, girls: 1 },
      { gradeId: "g2", name: "الثاني", boys: 1, girls: 0 },
    ]);
  });
});
