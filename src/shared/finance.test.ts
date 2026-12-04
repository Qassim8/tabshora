import { describe, expect, it } from "vitest";
import {
  ADJUSTMENT_EXCEEDS_REMAINING,
  balanceOfCharge,
  CHARGE_HAS_ALLOCATIONS,
  deriveChargeStatus,
  FinanceInvariantError,
  openChargesOf,
  studentAccountSummary,
  suggestAllocation,
  validateAdjustment,
  validateAllocation,
  validateChargeCancellation,
} from "./finance";
import { money } from "./money";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const charge = (
  n: number,
  amountMinor: number,
  dueDate: string,
  over: Partial<{ currency: string; lifecycle: "active" | "cancelled" }> = {},
) => ({
  id: id(n),
  amountMinor,
  dueDate,
  currency: over.currency ?? "SAR",
  lifecycle: over.lifecycle ?? "active",
});

const alloc = (n: number, amountMinor: number) => ({
  chargeId: id(n),
  amountMinor,
});
const adj = (n: number, amountMinor: number) => ({
  chargeId: id(n),
  amountMinor,
});

describe("balanceOfCharge", () => {
  it("is net of adjustments minus allocations", () => {
    const c = charge(1, 10000, "2026-09-01");
    expect(
      balanceOfCharge(c, [adj(1, -2000), adj(1, 500)], [alloc(1, 3000)]),
    ).toEqual(money(5500, "SAR"));
  });
  it("counts reversal allocations", () => {
    const c = charge(1, 10000, "2026-09-01");
    expect(balanceOfCharge(c, [], [alloc(1, 10000), alloc(1, -10000)])).toEqual(
      money(10000, "SAR"),
    );
  });
  it("is zero for a cancelled charge", () => {
    expect(
      balanceOfCharge(
        charge(1, 10000, "2026-09-01", { lifecycle: "cancelled" }),
        [],
        [],
      ),
    ).toEqual(money(0, "SAR"));
  });
  it("throws instead of clamping when a discount exceeds the amount", () => {
    expect(() =>
      balanceOfCharge(charge(1, 1000, "2026-09-01"), [adj(1, -5000)], []),
    ).toThrow(FinanceInvariantError);
  });
  it("throws when a later discount leaves paid above net (no credit)", () => {
    // Paid 1000 in full, then a 300 discount slipped past the guard.
    expect(() =>
      balanceOfCharge(
        charge(1, 1000, "2026-09-01"),
        [adj(1, -300)],
        [alloc(1, 1000)],
      ),
    ).toThrow(FinanceInvariantError);
  });
  it("the account summary surfaces the same invariant", () => {
    expect(() =>
      studentAccountSummary(
        [charge(1, 1000, "2026-09-01")],
        [adj(1, -300)],
        [alloc(1, 1000)],
        "2026-12-04",
      ),
    ).toThrow(FinanceInvariantError);
  });
});

describe("validateAdjustment", () => {
  const c = charge(1, 10000, "2026-09-01");
  it("accepts a discount within the remaining amount", () => {
    expect(() =>
      validateAdjustment(c, [], [alloc(1, 6000)], -4000),
    ).not.toThrow();
  });
  it("rejects a discount larger than the remaining amount", () => {
    expect(() => validateAdjustment(c, [], [alloc(1, 6000)], -4001)).toThrow(
      ADJUSTMENT_EXCEEDS_REMAINING,
    );
  });
  it("rejects any discount on a fully paid charge", () => {
    expect(() => validateAdjustment(c, [], [alloc(1, 10000)], -1)).toThrow(
      ADJUSTMENT_EXCEEDS_REMAINING,
    );
  });
  it("counts earlier adjustments and reversals", () => {
    // net 10000-2000 = 8000; paid 5000 then reversed 5000, then 3000.
    const allocs = [alloc(1, 5000), alloc(1, -5000), alloc(1, 3000)];
    expect(() =>
      validateAdjustment(c, [adj(1, -2000)], allocs, -5000),
    ).not.toThrow();
    expect(() => validateAdjustment(c, [adj(1, -2000)], allocs, -5001)).toThrow(
      ADJUSTMENT_EXCEEDS_REMAINING,
    );
  });
  it("accepts a late fee on a paid charge", () => {
    expect(() =>
      validateAdjustment(c, [], [alloc(1, 10000)], 500),
    ).not.toThrow();
  });
  it("rejects zero and cancelled charges", () => {
    expect(() => validateAdjustment(c, [], [], 0)).toThrow();
    expect(() =>
      validateAdjustment(
        charge(1, 10000, "2026-09-01", { lifecycle: "cancelled" }),
        [],
        [],
        -100,
      ),
    ).toThrow();
  });
});

describe("validateChargeCancellation", () => {
  const c = charge(1, 10000, "2026-09-01");
  it("allows a charge with no allocations", () => {
    expect(() => validateChargeCancellation(c, [])).not.toThrow();
  });
  it("allows a charge whose payment was cancelled (reversed)", () => {
    expect(() =>
      validateChargeCancellation(c, [alloc(1, 4000), alloc(1, -4000)]),
    ).not.toThrow();
  });
  it("rejects a charge with effective allocations", () => {
    expect(() => validateChargeCancellation(c, [alloc(1, 1)])).toThrow(
      CHARGE_HAS_ALLOCATIONS,
    );
  });
  it("rejects an already cancelled charge", () => {
    expect(() =>
      validateChargeCancellation(
        charge(1, 10000, "2026-09-01", { lifecycle: "cancelled" }),
        [],
      ),
    ).toThrow();
  });
});

describe("deriveChargeStatus", () => {
  const asOf = "2026-12-04";
  it("paid", () => {
    expect(
      deriveChargeStatus(
        charge(1, 1000, "2026-09-01"),
        [],
        [alloc(1, 1000)],
        asOf,
      ),
    ).toBe("paid");
  });
  it("paid when fully discounted (100% scholarship)", () => {
    expect(
      deriveChargeStatus(
        charge(1, 1000, "2026-09-01"),
        [adj(1, -1000)],
        [],
        asOf,
      ),
    ).toBe("paid");
  });
  it("due before due date with nothing paid", () => {
    expect(
      deriveChargeStatus(charge(1, 1000, "2027-01-10"), [], [], asOf),
    ).toBe("due");
  });
  it("due on the due date itself", () => {
    expect(deriveChargeStatus(charge(1, 1000, asOf), [], [], asOf)).toBe("due");
  });
  it("partial before due date", () => {
    expect(
      deriveChargeStatus(
        charge(1, 1000, "2027-01-10"),
        [],
        [alloc(1, 400)],
        asOf,
      ),
    ).toBe("partial");
  });
  it("overdue wins over partial after due date", () => {
    expect(
      deriveChargeStatus(
        charge(1, 1000, "2026-09-01"),
        [],
        [alloc(1, 400)],
        asOf,
      ),
    ).toBe("overdue");
  });
  it("cancelled", () => {
    expect(
      deriveChargeStatus(
        charge(1, 1000, "2026-09-01", { lifecycle: "cancelled" }),
        [],
        [],
        asOf,
      ),
    ).toBe("cancelled");
  });
  it("late fee re-opens a paid charge", () => {
    expect(
      deriveChargeStatus(
        charge(1, 1000, "2026-09-01"),
        [adj(1, 50)],
        [alloc(1, 1000)],
        asOf,
      ),
    ).toBe("overdue");
  });
});

describe("studentAccountSummary", () => {
  it("splits by currency and ignores cancelled charges", () => {
    const charges = [
      charge(1, 10000, "2026-09-01"),
      charge(2, 10000, "2027-01-10"),
      charge(3, 50000, "2026-09-01", { lifecycle: "cancelled" }),
      charge(4, 2000, "2026-09-01", { currency: "USD" }),
    ];
    const res = studentAccountSummary(
      charges,
      [adj(1, -1000), adj(2, 200)],
      [alloc(1, 4000), alloc(4, 2000)],
      "2026-12-04",
    );
    expect(res).toEqual([
      {
        currency: "SAR",
        grossMinor: 20000,
        discountMinor: 1000,
        surchargeMinor: 200,
        netMinor: 19200,
        paidMinor: 4000,
        remainingMinor: 15200,
        overdueMinor: 5000,
      },
      {
        currency: "USD",
        grossMinor: 2000,
        discountMinor: 0,
        surchargeMinor: 0,
        netMinor: 2000,
        paidMinor: 2000,
        remainingMinor: 0,
        overdueMinor: 0,
      },
    ]);
  });
  it("is empty with no charges", () => {
    expect(studentAccountSummary([], [], [], "2026-12-04")).toEqual([]);
  });
});

describe("suggestAllocation", () => {
  const charges = [
    charge(3, 5000, "2027-04-01"),
    charge(1, 5000, "2026-09-01"),
    charge(2, 5000, "2027-01-10"),
  ];
  const open = openChargesOf(charges, [], [alloc(1, 1000)]);

  it("allocates oldest first", () => {
    expect(suggestAllocation(money(6000, "SAR"), open)).toEqual({
      allocations: [
        { chargeId: id(1), amountMinor: 4000 },
        { chargeId: id(2), amountMinor: 2000 },
      ],
      unallocated: money(0, "SAR"),
    });
  });
  it("zero amount allocates nothing", () => {
    expect(suggestAllocation(money(0, "SAR"), open)).toEqual({
      allocations: [],
      unallocated: money(0, "SAR"),
    });
  });
  it("keeps the excess unallocated when amount exceeds the total due", () => {
    const res = suggestAllocation(money(20000, "SAR"), open);
    expect(res.allocations.reduce((s, a) => s + a.amountMinor, 0)).toBe(14000);
    expect(res.unallocated).toEqual(money(6000, "SAR"));
  });
  it("skips charges in other currencies", () => {
    const mixed = openChargesOf(
      [charge(9, 5000, "2026-01-01", { currency: "USD" }), ...charges],
      [],
      [],
    );
    const res = suggestAllocation(money(1000, "SAR"), mixed);
    expect(res.allocations).toEqual([{ chargeId: id(1), amountMinor: 1000 }]);
  });
  it("returns everything unallocated when no charge matches the currency", () => {
    expect(suggestAllocation(money(1000, "USD"), open).unallocated).toEqual(
      money(1000, "USD"),
    );
  });
  it("skips cancelled and fully paid charges", () => {
    const list = openChargesOf(
      [
        charge(1, 5000, "2026-01-01", { lifecycle: "cancelled" }),
        charge(2, 5000, "2026-02-01"),
        charge(3, 5000, "2026-03-01"),
      ],
      [],
      [alloc(2, 5000)],
    );
    expect(suggestAllocation(money(100, "SAR"), list).allocations).toEqual([
      { chargeId: id(3), amountMinor: 100 },
    ]);
  });
  it("breaks due-date ties deterministically", () => {
    const list = openChargesOf(
      [charge(5, 100, "2026-01-01"), charge(4, 100, "2026-01-01")],
      [],
      [],
    );
    expect(
      suggestAllocation(money(100, "SAR"), list).allocations[0]?.chargeId,
    ).toBe(id(4));
  });
  it("rejects negative amounts", () => {
    expect(() => suggestAllocation(money(-1, "SAR"), open)).toThrow(RangeError);
  });
});

describe("validateAllocation", () => {
  const open = openChargesOf(
    [charge(1, 5000, "2026-09-01"), charge(2, 5000, "2026-10-01")],
    [],
    [],
  );
  it("accepts a valid manual split", () => {
    expect(() =>
      validateAllocation(
        money(6000, "SAR"),
        [alloc(2, 5000), alloc(1, 1000)],
        open,
      ),
    ).not.toThrow();
  });
  it("rejects over-allocating the payment", () => {
    expect(() =>
      validateAllocation(money(1000, "SAR"), [alloc(1, 2000)], open),
    ).toThrow();
  });
  it("rejects over-allocating a charge", () => {
    expect(() =>
      validateAllocation(money(9000, "SAR"), [alloc(1, 6000)], open),
    ).toThrow();
  });
  it("rejects applying to the same charge twice", () => {
    expect(() =>
      validateAllocation(
        money(9000, "SAR"),
        [alloc(1, 100), alloc(1, 100)],
        open,
      ),
    ).toThrow();
  });
});
