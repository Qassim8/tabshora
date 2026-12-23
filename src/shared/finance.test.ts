import { describe, expect, it } from "vitest";
import type { CurrencyCode } from "./schemas";
import {
  ADJUSTMENT_EXCEEDS_FAMILY_PAID,
  ADJUSTMENT_EXCEEDS_NET,
  addMonths,
  allocatePayment,
  balanceOfCharge,
  CANCEL_EXCEEDS_FAMILY_PAID,
  chargeStatus,
  addToComingLines,
  comingDates,
  familyAccountSummary,
  familyNetPaid,
  familyStanding,
  FinanceInvariantError,
  PAYMENT_EXCEEDS_BALANCE,
  percentOf,
  chargeTotals,
  feeParts,
  isGrantedDiscount,
  liveAdjustments,
  planCancellation,
  planRebalance,
  planRefund,
  refundMethodOf,
  presetAmount,
  rescheduleRemaining,
  scheduleStatus,
  siblingOrder,
  siblingDiscountAlerts,
  suggestDiscounts,
  suggestSchedule,
  validateAdjustment,
  validateChargeCancellation,
  yearNetPaid,
  type AllocationRow,
  type OpenCharge,
} from "./finance";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const YEAR = id(900);

type Over = Partial<{
  currency: string;
  lifecycle: "active" | "cancelled";
  kind: "fee" | "opening_balance";
  chargedOn: string;
}>;
const charge = (n: number, amountMinor: number, over: Over = {}) => ({
  id: id(n),
  amountMinor,
  currency: over.currency ?? "SAR",
  lifecycle: over.lifecycle ?? "active",
  kind: over.kind ?? "fee",
  chargedOn: over.chargedOn ?? "2026-08-25",
  academicYearId: YEAR,
});
const alloc = (n: number, amountMinor: number, receivedOn = "2026-09-01") => ({
  chargeId: id(n),
  amountMinor,
  receivedOn,
});
const adj = (n: number, amountMinor: number) => ({
  chargeId: id(n),
  amountMinor,
});

/** Open charge for allocation: n = charge, student number, fee kind. */
const open = (
  n: number,
  balanceMinor: number,
  over: Partial<OpenCharge> = {},
): OpenCharge => ({
  chargeId: id(n),
  kind: "fee",
  chargedOn: "2026-08-25",
  studentNumber: `S-${n}`,
  feeKind: "tuition",
  currency: "SAR",
  balanceMinor,
  ...over,
});

describe("family and year totals", () => {
  const ledger = {
    charges: [
      charge(1, 10000),
      { ...charge(2, 5000), academicYearId: id(901) },
      charge(3, 700, { currency: "USD" }),
      charge(4, 900, { lifecycle: "cancelled" }),
    ],
    adjustments: [adj(1, -1000)],
    allocations: [
      alloc(1, 4000, "2026-09-01"),
      alloc(1, 2000, "2026-10-01"),
      alloc(2, 1000, "2026-09-05"),
      alloc(3, 300),
    ],
  };
  it("familyNetPaid sums net and paid of one currency across years", () => {
    expect(familyNetPaid(ledger, "SAR")).toEqual({
      netMinor: 9000 + 5000,
      paidMinor: 7000,
    });
    expect(familyNetPaid(ledger, "USD")).toEqual({ netMinor: 700, paidMinor: 300 });
    expect(familyNetPaid(ledger, "EGP")).toEqual({ netMinor: 0, paidMinor: 0 });
  });
  it("yearNetPaid is per year, and asOf drops later payments", () => {
    expect(yearNetPaid(ledger, YEAR, "SAR")).toEqual({ netMinor: 9000, paidMinor: 6000 });
    expect(yearNetPaid(ledger, id(901), "SAR")).toEqual({ netMinor: 5000, paidMinor: 1000 });
    expect(yearNetPaid(ledger, YEAR, "SAR", "2026-09-30")).toEqual({
      netMinor: 9000,
      paidMinor: 4000,
    });
  });
});

describe("one charge", () => {
  it("net = gross + adjustments; balance = net - allocations", () => {
    const c = charge(1, 10000);
    expect(balanceOfCharge(c, [adj(1, -1000)], [alloc(1, 4000)])).toBe(5000);
    expect(chargeStatus(c, [adj(1, -1000)], [alloc(1, 4000)])).toBe("partial");
    expect(chargeStatus(c, [], [])).toBe("unpaid");
    expect(chargeStatus(c, [adj(1, -10000)], [])).toBe("paid");
  });

  it("throws instead of hiding more paid than the net", () => {
    expect(() => balanceOfCharge(charge(1, 100), [], [alloc(1, 150)])).toThrow(
      FinanceInvariantError,
    );
  });
});

describe("allocatePayment", () => {
  it("spreads irregular payments 2000, 1700, 2500 across three children", () => {
    // Three children, one yearly tuition each (3000 / 2500 / 2000).
    let charges = [
      open(1, 3000, { studentNumber: "S-0003" }),
      open(2, 2500, { studentNumber: "S-0001" }),
      open(3, 2000, { studentNumber: "S-0002" }),
    ];
    const pay = (amount: number) => {
      const plan = allocatePayment(amount, charges, { allowCredit: false });
      charges = charges.map((c) => ({
        ...c,
        balanceMinor:
          c.balanceMinor -
          plan.allocations
            .filter((a) => a.chargeId === c.chargeId)
            .reduce((s, a) => s + a.amountMinor, 0),
      }));
      return plan;
    };
    // Same chargedOn: by student number S-0001 (charge 2), S-0002 (3), S-0003 (1).
    expect(pay(2000).allocations).toEqual([
      { chargeId: id(2), amountMinor: 2000 },
    ]);
    expect(pay(1700).allocations).toEqual([
      { chargeId: id(2), amountMinor: 500 },
      { chargeId: id(3), amountMinor: 1200 },
    ]);
    expect(pay(2500).allocations).toEqual([
      { chargeId: id(3), amountMinor: 800 },
      { chargeId: id(1), amountMinor: 1700 },
    ]);
    expect(charges.map((c) => c.balanceMinor)).toEqual([1300, 0, 0]);
  });

  it("pays the opening balance first, then the oldest charge", () => {
    const plan = allocatePayment(
      1500,
      [
        open(1, 1000, { chargedOn: "2026-08-01" }),
        open(2, 800, {
          kind: "opening_balance",
          chargedOn: "2026-09-01",
          studentNumber: null,
          feeKind: null,
        }),
        open(3, 1000, { chargedOn: "2026-07-01" }),
      ],
      { allowCredit: false },
    );
    expect(plan.allocations).toEqual([
      { chargeId: id(2), amountMinor: 800 },
      { chargeId: id(3), amountMinor: 700 },
    ]);
  });

  it("orders by fee kind for the same child and date", () => {
    const plan = allocatePayment(
      600,
      [
        open(1, 500, { feeKind: "books", studentNumber: "S-1" }),
        open(2, 500, { feeKind: "registration", studentNumber: "S-1" }),
      ],
      { allowCredit: false },
    );
    expect(plan.allocations[0]).toEqual({ chargeId: id(2), amountMinor: 500 });
  });

  it("rejects a surplus or turns it into credit, depending on the policy", () => {
    const charges = [open(1, 1000)];
    expect(() =>
      allocatePayment(1500, charges, { allowCredit: false }),
    ).toThrow(PAYMENT_EXCEEDS_BALANCE);
    const plan = allocatePayment(1500, charges, { allowCredit: true });
    expect(plan.allocations).toEqual([{ chargeId: id(1), amountMinor: 1000 }]);
    expect(plan.creditMinor).toBe(500);
  });

  it("never mixes currencies", () => {
    expect(() =>
      allocatePayment(100, [open(1, 50), open(2, 50, { currency: "USD" })], {
        allowCredit: false,
      }),
    ).toThrow(FinanceInvariantError);
  });
});

describe("cumulative schedule", () => {
  const lines = [
    { dueDate: "2026-09-01", amountMinor: 2000, label: "الدفعة 1" },
    { dueDate: "2026-11-01", amountMinor: 2000, label: "الدفعة 2" },
    { dueDate: "2027-01-01", amountMinor: 2000, label: "الدفعة 3" },
  ];

  it("no overdue before the first date", () => {
    const st = scheduleStatus(lines, 6000, 0, "2026-08-31");
    expect(st.overdueMinor).toBe(0);
    expect(st.lines.map((l) => l.state)).toEqual([
      "upcoming",
      "upcoming",
      "upcoming",
    ]);
  });

  it("overdue = expected up to today - paid up to today", () => {
    const st = scheduleStatus(lines, 6000, 2500, "2026-11-15");
    expect(st.expectedToDateMinor).toBe(4000);
    expect(st.overdueMinor).toBe(1500);
    expect(st.lines.map((l) => l.state)).toEqual([
      "paid",
      "overdue",
      "upcoming",
    ]);
    expect(st.lines[1]?.coveredMinor).toBe(500);
  });

  it("a payment ahead of the schedule covers coming lines (partial, not overdue)", () => {
    const st = scheduleStatus(lines, 6000, 3000, "2026-10-01");
    expect(st.overdueMinor).toBe(0);
    expect(st.lines.map((l) => l.state)).toEqual([
      "paid",
      "partial",
      "upcoming",
    ]);
  });

  it("a schedule that does not cover the net leaves an unscheduled part", () => {
    const summary = familyAccountSummary(
      {
        charges: [charge(1, 8000)],
        adjustments: [],
        allocations: [],
        schedules: [{ academicYearId: YEAR, currency: "SAR", lines }],
      },
      "2026-09-15",
    );
    expect(summary[0]).toMatchObject({
      netMinor: 8000,
      scheduledMinor: 6000,
      unscheduledMinor: 2000,
      overdueMinor: 2000,
      hasSchedule: true,
    });
  });

  it("no schedule: no overdue, only a remaining balance", () => {
    const [s] = familyAccountSummary(
      {
        charges: [charge(1, 8000)],
        adjustments: [],
        allocations: [alloc(1, 1000)],
        schedules: [],
      },
      "2027-06-01",
    );
    expect(s).toMatchObject({
      remainingMinor: 7000,
      overdueMinor: 0,
      unscheduledMinor: 0,
      hasSchedule: false,
    });
    expect(familyStanding(s ? [s] : [])).toBe("remaining");
  });

  it("counts only payments received up to the date", () => {
    const [s] = familyAccountSummary(
      {
        charges: [charge(1, 6000)],
        adjustments: [],
        allocations: [
          alloc(1, 2000, "2026-09-01"),
          alloc(1, 2000, "2026-12-01"),
        ],
        schedules: [{ academicYearId: YEAR, currency: "SAR", lines }],
      },
      "2026-11-15",
    );
    expect(s?.paidMinor).toBe(4000);
    expect(s?.overdueMinor).toBe(2000);
  });

  it("lines beyond the net are trimmed (a discount after the schedule)", () => {
    const st = scheduleStatus(lines, 5000, 0, "2027-02-01");
    expect(st.lines.map((l) => l.effectiveMinor)).toEqual([2000, 2000, 1000]);
    expect(st.overdueMinor).toBe(5000);
  });

  it("standing", () => {
    const base = { netMinor: 100, remainingMinor: 0, overdueMinor: 0 };
    expect(familyStanding([])).toBe("none");
    expect(familyStanding([base])).toBe("paid");
    expect(
      familyStanding([{ ...base, remainingMinor: 10, overdueMinor: 10 }]),
    ).toBe("overdue");
  });
});

describe("suggestSchedule / reschedule", () => {
  it("equal lines, the rounding remainder on the last", () => {
    const lines = suggestSchedule(10001, "installments", 3, 1, "2026-09-30");
    expect(lines.map((l) => l.amountMinor)).toEqual([3333, 3333, 3335]);
    expect(lines.map((l) => l.dueDate)).toEqual([
      "2026-09-30",
      "2026-10-30",
      "2026-11-30",
    ]);
    expect(suggestSchedule(500, "single", 5, 1, "2026-09-01")).toHaveLength(1);
    expect(suggestSchedule(500, "none", 5, 1, "2026-09-01")).toEqual([]);
  });

  it("addMonths clamps to the month's end", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
  });

  it("keeps the covered part and spreads the rest over new dates", () => {
    const lines = suggestSchedule(6000, "installments", 3, 2, "2026-09-01");
    const next = rescheduleRemaining(lines, 9000, 2500, [
      "2026-12-01",
      "2027-01-01",
      "2027-02-01",
    ]);
    expect(next.map((l) => [l.dueDate, l.amountMinor])).toEqual([
      ["2026-09-01", 2000],
      ["2026-11-01", 500],
      ["2026-12-01", 2166],
      ["2027-01-01", 2166],
      ["2027-02-01", 2168],
    ]);
    expect(next.reduce((s, l) => s + l.amountMinor, 0)).toBe(9000);
  });

  it("adds the new part to a partly paid line due the same day", () => {
    const lines = suggestSchedule(6000, "installments", 3, 2, "2026-09-01");
    // 3500 paid: the 2026-11-01 line is half covered and still coming.
    const next = rescheduleRemaining(lines, 9000, 3500, ["2026-11-01"]);
    expect(next.map((l) => [l.dueDate, l.amountMinor, l.label])).toEqual([
      ["2026-09-01", 2000, "الدفعة 1"],
      ["2026-11-01", 7000, "الدفعة 2"],
    ]);
  });

  it("coming dates are the uncovered future lines", () => {
    const lines = suggestSchedule(6000, "installments", 3, 2, "2026-09-01");
    expect(comingDates(lines, 6000, 2000, "2026-10-01")).toEqual([
      "2026-11-01",
      "2027-01-01",
    ]);
    expect(comingDates([], 0, 0, "2026-10-01")).toEqual(["2026-11-01"]);
  });
});

describe("discounts", () => {
  it("converts a percent with half-up rounding", () => {
    expect(percentOf(333, 12.5)).toBe(42); // 41.625
    expect(percentOf(1000, 10)).toBe(100);
    expect(percentOf(105, 10)).toBe(11); // 10.5 -> 11
    expect(percentOf(1234567, 33.33)).toBe(411481); // 411480.17...
    expect(presetAmount({ type: "percent", value: 10 }, 1205)).toBe(-121);
    expect(presetAmount({ type: "amount", value: 5000 }, 3000)).toBe(-3000);
  });

  it("a discount may not take the charge below zero", () => {
    expect(() =>
      validateAdjustment({
        chargeNetMinor: 1000,
        familyNetMinor: 5000,
        familyPaidMinor: 0,
        amountMinor: -1500,
        refundPolicy: "family_credit",
      }),
    ).toThrow(ADJUSTMENT_EXCEEDS_NET);
  });

  it("is checked on the family: paid money moves to siblings", () => {
    const base = {
      chargeNetMinor: 1000,
      familyNetMinor: 5000,
      familyPaidMinor: 4500,
    } as const;
    // The charge is fully paid, but the family still owes 500: a 500 discount fits.
    expect(() =>
      validateAdjustment({ ...base, amountMinor: -500, refundPolicy: "none" }),
    ).not.toThrow();
    expect(() =>
      validateAdjustment({ ...base, amountMinor: -600, refundPolicy: "none" }),
    ).toThrow(ADJUSTMENT_EXCEEDS_FAMILY_PAID);
    expect(() =>
      validateAdjustment({
        ...base,
        amountMinor: -600,
        refundPolicy: "family_credit",
      }),
    ).not.toThrow();
  });

  it("cancellation follows the same family rule", () => {
    const c = {
      chargeNetMinor: 1000,
      familyNetMinor: 3000,
      familyPaidMinor: 2500,
      alreadyCancelled: false,
    };
    expect(() =>
      validateChargeCancellation({ ...c, refundPolicy: "none" }),
    ).toThrow(CANCEL_EXCEEDS_FAMILY_PAID);
    expect(() =>
      validateChargeCancellation({ ...c, refundPolicy: "manual" }),
    ).not.toThrow();
  });

  it("suggests the most specific sibling preset, never for the eldest", () => {
    const children = [1, 2, 3].map((n) => ({
      studentId: id(n),
      studentNumber: `S-${n}`,
      birthDate: `20${12 + 2 * n}-01-01`,
      firstEnrolledOn: "2024-09-01",
    }));
    const presets = [
      {
        id: id(50),
        type: "percent" as const,
        currency: null,
        siblingOrderAtLeast: 2,
        archivedAt: null,
      },
      {
        id: id(51),
        type: "percent" as const,
        currency: null,
        siblingOrderAtLeast: 3,
        archivedAt: null,
      },
      {
        id: id(52),
        type: "amount" as const,
        currency: "USD",
        siblingOrderAtLeast: 2,
        archivedAt: null,
      },
      {
        id: id(53),
        type: "percent" as const,
        currency: null,
        siblingOrderAtLeast: null,
        archivedAt: null,
      },
    ];
    expect(siblingOrder(children, id(3), "age")).toBe(3);
    expect(
      suggestDiscounts(
        { children },
        { studentId: id(1), currency: "SAR" },
        presets,
        "age",
      ),
    ).toEqual([]);
    expect(
      suggestDiscounts(
        { children },
        { studentId: id(2), currency: "SAR" },
        presets,
        "age",
      ),
    ).toEqual([id(50)]);
    expect(
      suggestDiscounts(
        { children },
        { studentId: id(3), currency: "SAR" },
        presets,
        "age",
      ),
    ).toEqual([id(51)]);
  });

  /** Three children enrolled in 2023; the eldest of all enrolled fourth. */
  const family = [
    { n: 1, birth: "2014-05-01", since: "2023-09-01", num: "1002" },
    { n: 2, birth: "2016-05-01", since: "2023-09-01", num: "1010" },
    { n: 3, birth: "2018-05-01", since: "2024-09-01", num: "1001" },
    { n: 4, birth: "2012-05-01", since: "2026-09-01", num: "1003" },
  ].map((c) => ({
    studentId: id(c.n),
    studentNumber: c.num,
    birthDate: c.birth,
    firstEnrolledOn: c.since,
  }));

  it("enrollment order: the child enrolled fourth is the fourth, even the eldest", () => {
    expect(siblingOrder(family, id(4), "enrollment")).toBe(4);
    expect(siblingOrder(family, id(4), "age")).toBe(1);
    // Same first enrollment: the student number breaks the tie (numerically).
    expect(siblingOrder(family, id(1), "enrollment")).toBe(1);
    expect(siblingOrder(family, id(2), "enrollment")).toBe(2);
    expect(siblingOrder(family, id(3), "enrollment")).toBe(3);
  });

  describe("sibling discount alerts", () => {
    const presets = [
      {
        id: id(60),
        type: "percent" as const,
        currency: null,
        siblingOrderAtLeast: 2,
        archivedAt: null,
      },
      {
        id: id(61),
        type: "percent" as const,
        currency: null,
        siblingOrderAtLeast: 4,
        archivedAt: null,
      },
    ];
    // Before the fourth: child 2 holds the 2nd-child preset, 3 holds none yet.
    const withFees = family.map((c) => ({
      ...c,
      currency: "SAR" as CurrencyCode | null,
      appliedPresetIds: c.studentId === id(2) ? [id(60)] : [],
    }));

    it("age order: an elder child enrolled fourth puts the alert on a younger one", () => {
      const alerts = siblingDiscountAlerts(withFees, presets, "age", []);
      // Ages: 4,1,2,3 → child 1 is now 2nd, child 3 is now 4th.
      expect(alerts).toEqual([
        { studentId: id(1), presetId: id(60), order: 2 },
        { studentId: id(3), presetId: id(61), order: 4 },
      ]);
    });

    it("enrollment order: no alert for children already enrolled", () => {
      const alerts = siblingDiscountAlerts(
        withFees.map((c) =>
          c.studentId === id(3) ? { ...c, appliedPresetIds: [id(60)] } : c,
        ),
        presets,
        "enrollment",
        [],
      );
      expect(alerts).toEqual([
        { studentId: id(4), presetId: id(61), order: 4 },
      ]);
    });

    it("skips a dismissed suggestion and a child without fees", () => {
      const alerts = siblingDiscountAlerts(
        withFees.map((c) =>
          c.studentId === id(3) ? { ...c, currency: null } : c,
        ),
        presets,
        "age",
        [{ studentId: id(1), presetId: id(60) }],
      );
      expect(alerts).toEqual([]);
    });
  });
});

describe("planRebalance", () => {
  const at = (n: number) => `2026-09-0${n}T10:00:00+03:00`;
  const row = (
    n: number,
    payment: number,
    chargeN: number,
    amount: number,
    t = 1,
  ): AllocationRow => ({
    id: id(100 + n),
    paymentId: id(200 + payment),
    chargeId: id(chargeN),
    amountMinor: amount,
    reversesAllocationId: null,
    createdAt: at(t),
  });
  const key = (n: number, netMinor: number, studentNumber = `S-${n}`) => ({
    chargeId: id(n),
    kind: "fee" as const,
    chargedOn: "2026-08-25",
    studentNumber,
    feeKind: "tuition" as const,
    netMinor,
  });

  // Child 1 fully paid (3000 by payment A); child 2 owes 2000 of 3000.
  const input = {
    charges: [key(1, 2000), key(2, 3000)],
    allocations: [row(1, 1, 1, 3000, 1), row(2, 2, 2, 1000, 2)],
    payments: [
      { id: id(201), receivedOn: "2026-09-01", amountMinor: 3000 },
      { id: id(202), receivedOn: "2026-09-02", amountMinor: 1000 },
    ],
    consumeCredit: false,
  };

  it("moves the excess of a discounted charge to a sibling's charge", () => {
    // Child 1 got a 1000 discount: 1000 of payment A moves to child 2.
    const plan = planRebalance(input);
    expect(plan.reversals).toEqual([
      {
        allocationId: id(101),
        paymentId: id(201),
        chargeId: id(1),
        amountMinor: 1000,
      },
    ]);
    expect(plan.allocations).toEqual([
      { paymentId: id(201), chargeId: id(2), amountMinor: 1000 },
    ]);
    expect(plan.excessMinor).toBe(0);
  });

  it("is deterministic: the same state gives the same plan", () => {
    const shuffled = {
      ...input,
      charges: [...input.charges].reverse(),
      allocations: [...input.allocations].reverse(),
      payments: [...input.payments].reverse(),
    };
    expect(planRebalance(shuffled)).toEqual(planRebalance(input));
    expect(planRebalance(input)).toEqual(planRebalance(input));
  });

  it("reports what nothing can absorb", () => {
    const plan = planRebalance({
      ...input,
      charges: [key(1, 0), key(2, 1000)],
    });
    expect(plan.excessMinor).toBe(3000);
    expect(plan.allocations).toEqual([]);
  });

  it("consumes family credit on new charges when asked", () => {
    const plan = planRebalance({
      charges: [key(1, 3000), key(3, 2000, "S-9")],
      allocations: [row(1, 1, 1, 3000)],
      payments: [{ id: id(201), receivedOn: "2026-09-01", amountMinor: 4000 }],
      consumeCredit: true,
    });
    expect(plan.allocations).toEqual([
      { paymentId: id(201), chargeId: id(3), amountMinor: 1000 },
    ]);
    const without = planRebalance({
      charges: [key(1, 3000), key(3, 2000, "S-9")],
      allocations: [row(1, 1, 1, 3000)],
      payments: [{ id: id(201), receivedOn: "2026-09-01", amountMinor: 4000 }],
      consumeCredit: false,
    });
    expect(without.allocations).toEqual([]);
  });

  it("reverses newest allocations first and counts earlier reversals", () => {
    const rows = [
      row(1, 1, 1, 1000, 1),
      row(2, 2, 1, 1000, 2),
      { ...row(3, 2, 1, -400, 3), reversesAllocationId: id(102) },
    ];
    const plan = planRebalance({
      charges: [key(1, 1000), key(2, 5000)],
      allocations: rows,
      payments: [
        { id: id(201), receivedOn: "2026-09-01", amountMinor: 1000 },
        { id: id(202), receivedOn: "2026-09-02", amountMinor: 1000 },
      ],
      consumeCredit: false,
    });
    // Paid 1600 on a 1000 net: 600 reversed from the newest (only 600 left on it).
    expect(plan.reversals).toEqual([
      {
        allocationId: id(102),
        paymentId: id(202),
        chargeId: id(1),
        amountMinor: 600,
      },
    ]);
    expect(plan.allocations).toEqual([
      { paymentId: id(202), chargeId: id(2), amountMinor: 600 },
    ]);
  });
});

describe("addToComingLines (DEC-028)", () => {
  const lines = [
    { dueDate: "2026-09-01", amountMinor: 3400, label: "الدفعة 1" },
    { dueDate: "2026-11-01", amountMinor: 3400, label: "الدفعة 2" },
    { dueDate: "2027-01-01", amountMinor: 3400, label: "الدفعة 3" },
    { dueDate: "2027-03-01", amountMinor: 3400, label: "الدفعة 4" },
  ];

  it("adds a new child's fees to the coming dates and leaves past ones", () => {
    const out = addToComingLines(lines, 1001, "2026-12-19");
    expect(out.map((l) => l.amountMinor)).toEqual([3400, 3400, 3900, 3901]);
    expect(out.reduce((t, l) => t + l.amountMinor, 0)).toBe(13600 + 1001);
  });

  it("adds a line a month later when no date is left", () => {
    const out = addToComingLines(lines, 500, "2027-04-01");
    expect(out).toHaveLength(5);
    expect(out[4]).toMatchObject({ dueDate: "2027-05-01", amountMinor: 500 });
  });
});

describe("undoing a receipt: planCancellation and planRefund", () => {
  const key = (chargeId: string, chargedOn: string) => ({
    chargeId, chargedOn, kind: "fee" as const, studentNumber: "1", feeKind: null,
  });
  const row = (id: string, chargeId: string, amountMinor: number, createdAt = "2026-09-01T10:00:00Z", reversesAllocationId: string | null = null) => ({
    id, paymentId: "p", chargeId, amountMinor, createdAt, reversesAllocationId,
  });
  const charges = [key("old", "2026-09-01"), key("mid", "2026-10-01"), key("new", "2026-11-01")];
  // Out of order on purpose: rows of one moment have no order of their own.
  const rows = [row("b", "mid", 200), row("c", "new", 300), row("a", "old", 100)];
  const undo = (amountMinor: number, heldMinor = 600, allocations = rows) =>
    planRefund({ amountMinor, heldMinor, allocations, charges }).map((r) => [r.allocationId, r.amountMinor]);

  it("a cancellation takes back what each row still holds, and nothing already moved", () => {
    const moved = [...rows, row("b1", "mid", -50, "2026-10-01T10:00:00Z", "b"), row("a1", "old", -100, "2026-10-01T10:00:00Z", "a")];
    expect(planCancellation(moved)).toEqual([
      { allocationId: "b", chargeId: "mid", amountMinor: 150 },
      { allocationId: "c", chargeId: "new", amountMinor: 300 },
    ]);
  });

  it("a refund reopens the last fees covered, down to a part of one", () => {
    expect(undo(300)).toEqual([["c", 300]]);
    expect(undo(350)).toEqual([["c", 300], ["b", 50]]);
    expect(undo(600)).toEqual([["c", 300], ["b", 200], ["a", 100]]);
  });

  it("a later row goes before an earlier one, whatever its charge", () => {
    expect(undo(150, 700, [...rows, row("d", "old", 100, "2026-10-05T10:00:00Z")])).toEqual([["d", 100], ["c", 50]]);
  });

  it("money no fee used goes first", () => {
    expect(undo(40, 640)).toEqual([]);
    expect(undo(41, 640)).toEqual([["c", 1]]);
  });

  it("never more than what is held", () => {
    expect(() => undo(601)).toThrow();
    expect(() => undo(0)).toThrow();
  });

  it("goes back in cash when any of it was cash", () => {
    expect(refundMethodOf(["card", "cash"])).toBe("cash");
    expect(refundMethodOf(["bankak_sdg"])).toBe("bankak_sdg");
  });
});

describe("cancelled discounts and frozen fees (DEC-044)", () => {
  const adj = (over: { id: string; kind?: string; amountMinor: number; reversesAdjustmentId?: string | null; chargeId?: string }) => ({
    chargeId: "c", kind: "manual", reversesAdjustmentId: null, ...over,
  });
  const cancelled = [adj({ id: "a", amountMinor: -100 }), adj({ id: "r", amountMinor: 100, reversesAdjustmentId: "a" })];
  const kept = adj({ id: "b", amountMinor: -30 });

  it("neither the cancelled discount nor its reversal is live", () => {
    expect(liveAdjustments([...cancelled, kept])).toEqual([kept]);
  });

  it("only a granted discount can be cancelled", () => {
    expect(isGrantedDiscount(kept)).toBe(true);
    expect(isGrantedDiscount(cancelled[1]!)).toBe(false);
    for (const kind of ["withdrawal_waiver", "payer_transfer", "late_fee"])
      expect(isGrantedDiscount(adj({ id: "x", kind, amountMinor: -10 }))).toBe(false);
  });

  it("a reversal lowers the discounts, it is not a surcharge", () => {
    const charge = { id: "c", amountMinor: 1000, currency: "SAR", lifecycle: "active" as const, kind: "fee" as const, chargedOn: "2026-09-01" };
    const late = adj({ id: "l", kind: "late_fee", amountMinor: 7 });
    expect(chargeTotals([charge], [...cancelled, kept, late], [])[0]).toMatchObject({ discountMinor: 30, surchargeMinor: 7, netMinor: 977 });
  });

  it("the current payer's newest charge is edited; the rest is frozen at what a transfer left", () => {
    const charge = (id: string, familyAccountId: string, amountMinor: number, createdAt: string) => ({ id, familyAccountId, amountMinor, createdAt });
    const old = charge("old", "A", 1000, "2026-09-01T10:00:00Z");
    const now = charge("now", "B", 600, "2026-10-01T10:00:00Z");
    const moved = [adj({ id: "t", chargeId: "old", kind: "payer_transfer", amountMinor: -600 }), adj({ id: "d", chargeId: "old", amountMinor: -100 })];
    expect(feeParts([old, now], "B", moved)).toEqual({ own: now, previous: old, ownMinor: 600, frozenMinor: 400 });
    // Nothing on the current payer: all of it is frozen.
    expect(feeParts([old], "B", moved)).toEqual({ own: undefined, previous: old, ownMinor: 0, frozenMinor: 400 });
    // The first payer is back: their own charge, less what was moved away.
    expect(feeParts([old, now], "A", moved)).toEqual({ own: old, previous: now, ownMinor: 400, frozenMinor: 600 });
  });
});
