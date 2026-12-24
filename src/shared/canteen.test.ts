import { describe, expect, it } from "vitest";
import {
  besidePeriod,
  CANTEEN_FRIDAY,
  CANTEEN_FUTURE,
  CANTEEN_PERIODS,
  canteenDateProblem,
  canteenPeriodOf,
  canteenPeriodTitle,
  canteenReportTotals,
  canteenRights,
  canteenTotals,
  canteenWeekOf,
  weekDays,
} from "./canteen";
import { SYSTEM_ROLES } from "./roles";
import type { Grant } from "./schemas";

describe("canteenWeekOf", () => {
  it.each([
    // 2026-12-19 is a Saturday, 2026-12-24 the Thursday after it.
    ["2026-12-19", "2026-12-19", "2026-12-24"],
    ["2026-12-20", "2026-12-19", "2026-12-24"],
    ["2026-12-24", "2026-12-19", "2026-12-24"],
    // On a Friday, the week just ended.
    ["2026-12-25", "2026-12-19", "2026-12-24"],
    ["2026-12-26", "2026-12-26", "2026-12-31"],
    ["2027-01-01", "2026-12-26", "2026-12-31"],
  ])("%s is in %s – %s", (date, from, to) => {
    expect(canteenWeekOf(date)).toEqual({ from, to });
    expect(weekDays(from)).toHaveLength(6);
    expect(weekDays(from).at(-1)).toBe(to);
  });
});

it("takes no Friday and no day to come", () => {
  expect(canteenDateProblem("2026-12-24", "2026-12-26")).toBeNull();
  expect(canteenDateProblem("2026-12-25", "2026-12-26")).toBe(CANTEEN_FRIDAY);
  expect(canteenDateProblem("2026-12-27", "2026-12-26")).toBe(CANTEEN_FUTURE);
});

it("is for the owner, the general manager and the accountant only", () => {
  const rights = SYSTEM_ROLES.flatMap((r) =>
    r.grants.filter(([res]) => res === "canteen").map(([, a]) => [r.key, a]),
  );
  const all = ["view", "create", "update", "cancel"];
  expect(rights).toEqual([
    ["owner", expect.arrayContaining(all)],
    ["general_manager", all],
    ["accountant", all],
  ]);
});

describe("canteenTotals", () => {
  const revenue = (currency: string, paperMinor: number, coinsMinor: number) => ({
    currency,
    paperMinor,
    coinsMinor,
    status: "recorded" as const,
  });
  const purchase = (currency: string, amountMinor: number, count?: number) => ({
    currency,
    amountMinor,
    count,
    status: "recorded" as const,
  });

  it("adds paper and coins, takes off the purchases, and leaves the cancelled out", () => {
    expect(
      canteenTotals({
        currencies: ["SAR"],
        revenues: [
          revenue("SAR", 1000, 250),
          revenue("SAR", 0, 75),
          { ...revenue("SAR", 9999, 9999), status: "cancelled" },
        ],
        purchases: [
          purchase("SAR", 2000),
          purchase("SAR", 500, 3),
          { ...purchase("SAR", 7777), status: "cancelled" },
        ],
      }),
    ).toEqual([
      {
        currency: "SAR",
        paperMinor: 1000,
        coinsMinor: 325,
        revenueMinor: 1325,
        purchasesMinor: 2500,
        netMinor: -1175,
        purchaseCount: 4,
      },
    ]);
  });

  it("never adds two currencies, and shows a currency with nothing recorded", () => {
    const totals = canteenTotals({
      currencies: ["USD", "SAR"],
      revenues: [revenue("KWD", 5, 5)],
      purchases: [],
    });
    expect(totals.map((t) => [t.currency, t.revenueMinor])).toEqual([
      ["KWD", 10],
      ["SAR", 0],
      ["USD", 0],
    ]);
  });
});

describe("canteenRights", () => {
  const grant = (action: Grant["action"], branch: string | null): Grant => ({
    resource: "canteen",
    action,
    scopeType: branch ? "branch" : "school",
    scopeId: branch,
  });
  it("follow the grant and its branch, and end with cancelling", () => {
    const row = { branchId: "b1", status: "recorded" as const };
    expect(canteenRights(row, [grant("update", "b1")])).toEqual({
      canEdit: true,
      canCancel: false,
    });
    expect(canteenRights(row, [grant("update", "b2")]).canEdit).toBe(false);
    expect(
      canteenRights({ ...row, status: "cancelled" }, [
        grant("update", null),
        grant("cancel", null),
      ]),
    ).toEqual({ canEdit: false, canCancel: false });
  });
});

describe("the periods of the report (DEC-050)", () => {
  it.each([
    ["day", "2026-12-24", "2026-12-24", "2026-12-24"],
    ["week", "2026-12-21", "2026-12-19", "2026-12-24"],
    ["month", "2027-02-10", "2027-02-01", "2027-02-28"],
    ["quarter", "2026-11-05", "2026-10-01", "2026-12-31"],
    ["year", "2026-05-05", "2026-01-01", "2026-12-31"],
  ] as const)("a %s holding %s is %s – %s", (kind, on, from, to) => {
    expect(canteenPeriodOf(kind, on)).toEqual({ from, to });
  });

  it("steps back and forward without skipping or repeating a period", () => {
    for (const kind of CANTEEN_PERIODS) {
      let on = "2026-12-24";
      const back: string[] = [canteenPeriodOf(kind, on).from];
      for (let i = 0; i < 9; i += 1) {
        on = besidePeriod(kind, on, "before");
        back.push(canteenPeriodOf(kind, on).from);
      }
      expect(new Set(back).size).toBe(10);
      expect([...back].sort().reverse()).toEqual(back);
      for (let i = 8; i >= 0; i -= 1) {
        on = besidePeriod(kind, on, "after");
        expect(canteenPeriodOf(kind, on).from).toBe(back[i]);
      }
    }
  });

  it("passes over the Friday between two weeks and two days", () => {
    expect(besidePeriod("day", "2026-12-24", "after")).toBe("2026-12-26");
    expect(besidePeriod("day", "2026-12-26", "before")).toBe("2026-12-24");
    expect(besidePeriod("week", "2026-12-24", "after")).toBe("2026-12-26");
  });

  it("is named in words", () => {
    expect(canteenPeriodTitle("month", "2026-12-24")).toMatch(/ديسمبر.*2026/);
    expect(canteenPeriodTitle("quarter", "2026-12-24")).toBe("الربع الرابع 2026");
    expect(canteenPeriodTitle("year", "2026-12-24")).toBe("سنة 2026");
  });
});

describe("canteenReportTotals", () => {
  const sold = (date: string, paperMinor: number, coinsMinor: number) => ({
    date,
    currency: "SAR",
    paperMinor,
    coinsMinor,
    status: "recorded" as const,
  });
  const bought = (date: string, amountMinor: number) => ({
    date,
    currency: "SAR",
    amountMinor,
    status: "recorded" as const,
  });
  const facts = {
    currencies: ["SAR"],
    revenues: [
      sold("2026-11-30", 100, 10),
      sold("2026-12-01", 200, 20),
      sold("2026-12-02", 300, 30),
    ],
    purchases: [bought("2026-12-01", 500), bought("2026-12-05", 40)],
  };

  it("adds each month up, and the months to the total", () => {
    const [t] = canteenReportTotals({ step: "month", ...facts });
    expect(t).toMatchObject({
      paperMinor: 600,
      coinsMinor: 60,
      revenueMinor: 660,
      purchasesMinor: 540,
      netMinor: 120,
    });
    expect(
      t?.rows.map((r) => [r.start, r.paperMinor, r.coinsMinor, r.purchasesMinor, r.netMinor]),
    ).toEqual([
      ["2026-11-01", 100, 10, 0, 110],
      ["2026-12-01", 500, 50, 540, 10],
    ]);
  });

  it("day by day, a day with only an invoice among them", () => {
    const [t] = canteenReportTotals({ step: "day", ...facts });
    expect(t?.rows.map((r) => [r.start, r.netMinor])).toEqual([
      ["2026-11-30", 110],
      ["2026-12-01", -280],
      ["2026-12-02", 330],
      ["2026-12-05", -40],
    ]);
  });

  it("shows a currency with nothing recorded, with no rows", () => {
    expect(
      canteenReportTotals({ step: "day", currencies: ["SAR"], revenues: [], purchases: [] }),
    ).toEqual([expect.objectContaining({ currency: "SAR", netMinor: 0, rows: [] })]);
  });
});
