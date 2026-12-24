import { describe, expect, it } from "vitest";
import {
  canteenRights,
  canteenTotals,
  canteenWeekOf,
  weekDays,
} from "./canteen";
import type { Grant } from "./schemas";

describe("canteenWeekOf", () => {
  it.each([
    // 2026-12-20 is a Sunday, 2026-12-26 the Saturday after it.
    ["2026-12-20", "2026-12-20", "2026-12-26"],
    ["2026-12-24", "2026-12-20", "2026-12-26"],
    ["2026-12-26", "2026-12-20", "2026-12-26"],
    ["2026-12-27", "2026-12-27", "2027-01-02"],
    ["2027-01-01", "2026-12-27", "2027-01-02"],
  ])("%s is in %s – %s", (date, from, to) => {
    expect(canteenWeekOf(date)).toEqual({ from, to });
    expect(weekDays(from)).toHaveLength(7);
    expect(weekDays(from).at(-1)).toBe(to);
  });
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
