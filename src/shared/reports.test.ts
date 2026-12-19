import { describe, expect, it } from "vitest";
import {
  arrearsAt,
  asOfOf,
  cashNetRows,
  classifyAudit,
  collectionRows,
  daysBetween,
  discountPercentOf,
  dueInPeriod,
  expenseBreakdown,
  groupTotals,
  ledgerTotals,
  netTotalsByCurrency,
  periodProblem,
  previousPeriod,
  reportPeriod,
  totalsByCurrency,
  type LedgerRow,
} from "./reports";

const line = (dueDate: string, amountMinor: number) => ({
  dueDate,
  amountMinor,
  label: "دفعة",
});
const row = (over: Partial<LedgerRow>): LedgerRow => ({
  branchId: "b1",
  currency: "SAR",
  kind: "payment",
  amountMinor: 100,
  occurredOn: "2026-12-10",
  sourceId: null,
  ...over,
});

describe("periods", () => {
  it("a month runs from its first to its last day, February included", () => {
    expect(reportPeriod("month", "2026-12-19")).toEqual({
      kind: "month",
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(reportPeriod("month", "2028-02-10").to).toBe("2028-02-29");
    expect(reportPeriod("month", "2026-02-10").to).toBe("2026-02-28");
  });

  it("a quarter is the calendar quarter", () => {
    expect(reportPeriod("quarter", "2026-05-02")).toMatchObject({
      from: "2026-04-01",
      to: "2026-06-30",
    });
    expect(reportPeriod("quarter", "2026-12-31")).toMatchObject({
      from: "2026-10-01",
      to: "2026-12-31",
    });
  });

  it("the year is the academic year, else the calendar year", () => {
    const ay = { startDate: "2026-09-01", endDate: "2027-06-30" };
    expect(reportPeriod("year", "2026-12-19", { academicYear: ay })).toMatchObject(
      { from: "2026-09-01", to: "2027-06-30" },
    );
    expect(reportPeriod("year", "2026-12-19")).toMatchObject({
      from: "2026-01-01",
      to: "2026-12-31",
    });
  });

  it("a custom period takes its dates, and is checked", () => {
    const p = reportPeriod("custom", "2026-12-19", {
      custom: { from: "2026-11-05", to: "2026-11-20" },
    });
    expect(p).toEqual({ kind: "custom", from: "2026-11-05", to: "2026-11-20" });
    expect(periodProblem(p)).toBeNull();
    expect(periodProblem({ ...p, from: "2026-12-01" })).toBe(
      "تاريخ البداية بعد تاريخ النهاية",
    );
    expect(periodProblem({ ...p, from: "2020-01-01" })).toMatch(/سنتين/);
    expect(daysBetween("2026-12-01", "2026-12-01")).toBe(1);
  });

  it("cumulative figures are read at the end, or today while it runs", () => {
    const m = reportPeriod("month", "2026-12-19");
    expect(asOfOf(m, "2026-12-19")).toBe("2026-12-19");
    expect(asOfOf(m, "2027-01-05")).toBe("2026-12-31");
  });

  it("the previous period has the same length and ends the day before", () => {
    const p = previousPeriod({ kind: "custom", from: "2026-11-11", to: "2026-11-20" });
    expect(p).toMatchObject({ from: "2026-11-01", to: "2026-11-10" });
  });
});

describe("due in the period", () => {
  const lines = [
    line("2026-10-01", 40000),
    line("2026-11-01", 30000),
    line("2026-12-05", 30000),
  ];
  it("counts only the lines dated inside it", () => {
    const dec = { from: "2026-12-01", to: "2026-12-31" };
    expect(dueInPeriod(lines, 100000, dec)).toBe(30000);
    expect(dueInPeriod(lines, 100000, { from: "2026-10-01", to: "2026-12-31" })).toBe(
      100000,
    );
    expect(dueInPeriod(lines, 100000, { from: "2027-01-01", to: "2027-01-31" })).toBe(
      0,
    );
  });

  it("lines beyond the net fees are trimmed, not counted", () => {
    // Net 80,000 after a discount: Dec is trimmed to 10,000 (80 − 40 − 30).
    expect(dueInPeriod(lines, 80000, { from: "2026-12-01", to: "2026-12-31" })).toBe(
      10000,
    );
    expect(dueInPeriod(lines, 70000, { from: "2026-12-01", to: "2026-12-31" })).toBe(0);
  });

  it("the boundaries are inclusive", () => {
    expect(
      dueInPeriod([line("2026-12-01", 5), line("2026-12-31", 7)], 100, {
        from: "2026-12-01",
        to: "2026-12-31",
      }),
    ).toBe(12);
  });
});

describe("arrears (cumulative)", () => {
  const lines = [line("2026-10-01", 40000), line("2026-11-01", 30000), line("2026-12-05", 30000)];
  it("is expected up to the date less what was paid up to it, never below 0", () => {
    expect(arrearsAt(lines, 100000, 0, "2026-12-19")).toBe(100000);
    expect(arrearsAt(lines, 100000, 50000, "2026-12-19")).toBe(50000);
    expect(arrearsAt(lines, 100000, 100000, "2026-12-19")).toBe(0);
    // Paid ahead of the schedule: nothing late.
    expect(arrearsAt(lines, 100000, 90000, "2026-10-15")).toBe(0);
    // Before the first line falls due.
    expect(arrearsAt(lines, 100000, 0, "2026-09-30")).toBe(0);
  });
});

describe("collected", () => {
  const dec = { from: "2026-12-01", to: "2026-12-31" };
  it("receipts less cancelled receipts and refunds, by the ledger date", () => {
    const t = ledgerTotals(
      [
        row({ amountMinor: 1000 }),
        row({ amountMinor: 500, occurredOn: "2026-12-31" }),
        row({ kind: "payment_reversal", amountMinor: 200, occurredOn: "2026-12-12" }),
        row({ kind: "refund", amountMinor: 100, occurredOn: "2026-12-13" }),
        // Outside the period.
        row({ amountMinor: 9999, occurredOn: "2026-11-30" }),
        row({ amountMinor: 9999, occurredOn: "2027-01-01" }),
        // Not receipts.
        row({ kind: "opening", amountMinor: 7777 }),
      ],
      dec,
    );
    expect(t.get("b1|SAR")).toEqual({ collectedMinor: 1200, spentMinor: 0 });
  });

  it("a receipt cancelled later lowers the month it was cancelled in", () => {
    const rows = [
      row({ amountMinor: 1000, occurredOn: "2026-11-10" }),
      row({ kind: "payment_reversal", amountMinor: 1000, occurredOn: "2026-12-02" }),
    ];
    expect(ledgerTotals(rows, { from: "2026-11-01", to: "2026-11-30" }).get("b1|SAR")
      ?.collectedMinor).toBe(1000);
    expect(ledgerTotals(rows, dec).get("b1|SAR")?.collectedMinor).toBe(-1000);
  });

  it("branches and currencies stay apart", () => {
    const t = ledgerTotals(
      [row({ amountMinor: 10 }), row({ branchId: "b2", currency: "AED", amountMinor: 20 })],
      dec,
    );
    expect(t.get("b1|SAR")?.collectedMinor).toBe(10);
    expect(t.get("b2|AED")?.collectedMinor).toBe(20);
    expect(t.get("b1|AED")).toBeUndefined();
  });
});

describe("collected against due, per branch", () => {
  const branches = [
    { id: "b1", name: "الرياض", currency: "SAR" },
    { id: "b2", name: "أبوظبي", currency: "AED" },
  ];
  const ledger = ledgerTotals(
    [row({ amountMinor: 600 }), row({ branchId: "b2", currency: "AED", amountMinor: 50 })],
    { from: "2026-12-01", to: "2026-12-31" },
  );
  const facts = [
    { branchId: "b1", currency: "SAR", dueMinor: 1000, arrearsMinor: 300 },
    { branchId: "b1", currency: "SAR", dueMinor: 500, arrearsMinor: 0 },
    { branchId: "b2", currency: "AED", dueMinor: 20, arrearsMinor: 5 },
  ];

  it("one row per branch with the difference and the arrears", () => {
    const rows = collectionRows(branches, facts, ledger);
    expect(rows[0]).toMatchObject({
      branchName: "الرياض",
      dueMinor: 1500,
      collectedMinor: 600,
      differenceMinor: 900,
      arrearsMinor: 300,
    });
    // Collected more than was due: the difference is negative.
    expect(rows[1]).toMatchObject({ differenceMinor: -30, arrearsMinor: 5 });
  });

  it("a branch without facts shows zeros", () => {
    const rows = collectionRows([{ id: "b3", name: "جدة", currency: "SAR" }], [], ledger);
    expect(rows[0]).toMatchObject({ dueMinor: 0, collectedMinor: 0, differenceMinor: 0 });
  });

  it("totals are per currency, never mixed", () => {
    const totals = totalsByCurrency(collectionRows(branches, facts, ledger));
    expect(totals).toEqual([
      { currency: "AED", dueMinor: 20, collectedMinor: 50, differenceMinor: -30, arrearsMinor: 5 },
      { currency: "SAR", dueMinor: 1500, collectedMinor: 600, differenceMinor: 900, arrearsMinor: 300 },
    ]);
  });
});

describe("expenses by category", () => {
  const dec = { from: "2026-12-01", to: "2026-12-31" };
  const cats: Record<string, { id: string; name: string }> = {
    e1: { id: "c1", name: "إيجار" },
    e2: { id: "c2", name: "قرطاسية" },
    e3: { id: "c2", name: "قرطاسية" },
  };
  const categoryOf = (id: string) => cats[id] ?? null;

  it("sums per category, subtracts cancelled ones, orders by size and gives shares", () => {
    const rows = [
      row({ kind: "expense", amountMinor: 7000, sourceId: "e1" }),
      row({ kind: "expense", amountMinor: 2000, sourceId: "e2" }),
      row({ kind: "expense", amountMinor: 1500, sourceId: "e3" }),
      row({ kind: "expense_reversal", amountMinor: 500, sourceId: "e3" }),
      row({ kind: "expense", amountMinor: 999, sourceId: "e1", occurredOn: "2026-11-30" }),
      row({ kind: "payment", amountMinor: 123456 }),
    ];
    const [b] = expenseBreakdown(rows, dec, categoryOf);
    expect(b?.totalMinor).toBe(10000);
    expect(b?.slices.map((s) => [s.name, s.amountMinor, s.percent])).toEqual([
      ["إيجار", 7000, 70],
      ["قرطاسية", 3000, 30],
    ]);
  });

  it("an unknown expense lands under «بلا تصنيف»; a fully cancelled category disappears", () => {
    const rows = [
      row({ kind: "expense", amountMinor: 100, sourceId: "zz" }),
      row({ kind: "expense", amountMinor: 80, sourceId: "e1" }),
      row({ kind: "expense_reversal", amountMinor: 80, sourceId: "e1" }),
    ];
    const [b] = expenseBreakdown(rows, dec, categoryOf);
    expect(b?.slices).toEqual([
      { categoryId: "uncategorized", name: "بلا تصنيف", amountMinor: 100, percent: 100 },
    ]);
  });

  it("no expenses, no breakdown; currencies come apart", () => {
    expect(expenseBreakdown([row({})], dec, categoryOf)).toEqual([]);
    const two = expenseBreakdown(
      [
        row({ kind: "expense", amountMinor: 5, sourceId: "e1" }),
        row({ kind: "expense", currency: "AED", amountMinor: 9, sourceId: "e1" }),
      ],
      dec,
      categoryOf,
    );
    expect(two.map((b) => [b.currency, b.totalMinor])).toEqual([
      ["AED", 9],
      ["SAR", 5],
    ]);
  });
});

describe("net on a cash basis", () => {
  const dec = { from: "2026-12-01", to: "2026-12-31" };
  it("is collected − expenses, and a loss is negative", () => {
    const branches = [{ id: "b1", name: "الرياض", currency: "SAR" }];
    const ledger = ledgerTotals(
      [
        row({ amountMinor: 5000 }),
        row({ kind: "payment_reversal", amountMinor: 500 }),
        row({ kind: "expense", amountMinor: 1200, sourceId: "e1" }),
        row({ kind: "expense_reversal", amountMinor: 200, sourceId: "e1" }),
      ],
      dec,
    );
    const [r] = cashNetRows(branches, ledger);
    expect(r).toMatchObject({ collectedMinor: 4500, spentMinor: 1000, netMinor: 3500 });
    const loss = cashNetRows(branches, ledgerTotals([row({ kind: "expense", amountMinor: 300 })], dec));
    expect(loss[0]?.netMinor).toBe(-300);
  });

  it("totals per currency", () => {
    const rows = [
      { branchId: "a", branchName: "أ", currency: "SAR", collectedMinor: 10, spentMinor: 4, netMinor: 6 },
      { branchId: "b", branchName: "ب", currency: "SAR", collectedMinor: 5, spentMinor: 1, netMinor: 4 },
      { branchId: "c", branchName: "ج", currency: "AED", collectedMinor: 7, spentMinor: 7, netMinor: 0 },
    ];
    expect(netTotalsByCurrency(rows)).toEqual([
      { currency: "AED", collectedMinor: 7, spentMinor: 7, netMinor: 0 },
      { currency: "SAR", collectedMinor: 15, spentMinor: 5, netMinor: 10 },
    ]);
  });
});

describe("oversight classification", () => {
  it.each([
    ["payment.cancel", null, "receipt_cancelled", false],
    ["payment.cancel_after_closing", null, "receipt_cancelled", true],
    ["payment.refund", null, "refund", false],
    ["payment.backdate", null, "backdated", false],
    ["cash.reopen", null, "day_reopened", false],
    ["expense.cancel", null, "expense_cancelled", false],
    ["expense.cancel_after_closing", null, "expense_cancelled", true],
    ["cash.close", { differenceMinor: -2000 }, "cash_shortage", false],
    ["cash.close", { differenceMinor: 500 }, "cash_surplus", false],
  ] as const)("%s → %s", (action, after, kind, afterClosing) => {
    expect(classifyAudit({ action, after })).toEqual({ kind, afterClosing });
  });

  it("a balanced closing and other actions are not events", () => {
    expect(classifyAudit({ action: "cash.close", after: { differenceMinor: 0 } })).toBeNull();
    expect(classifyAudit({ action: "cash.close", after: null })).toBeNull();
    expect(classifyAudit({ action: "payment.create", after: null })).toBeNull();
  });
});

describe("discount figures", () => {
  it("percent of the fee, one decimal, 0 for a free charge", () => {
    expect(discountPercentOf(25000, 100000)).toBe(25);
    expect(discountPercentOf(333, 1000)).toBe(33.3);
    expect(discountPercentOf(10, 0)).toBe(0);
  });

  it("totals per group and currency, largest first", () => {
    const rows = [
      { by: "u1", name: "سارة", currency: "SAR", amountMinor: 100 },
      { by: "u2", name: "خالد", currency: "SAR", amountMinor: 900 },
      { by: "u1", name: "سارة", currency: "SAR", amountMinor: 50 },
      { by: "u1", name: "سارة", currency: "AED", amountMinor: 7 },
    ];
    const t = groupTotals(rows, (r) => ({ key: r.by, label: r.name }));
    expect(t.map((x) => [x.label, x.currency, x.count, x.totalMinor])).toEqual([
      ["سارة", "AED", 1, 7],
      ["خالد", "SAR", 1, 900],
      ["سارة", "SAR", 2, 150],
    ]);
  });
});
