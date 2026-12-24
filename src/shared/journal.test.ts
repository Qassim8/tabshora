import { describe, expect, it } from "vitest";
import type { CashMovement } from "./schemas";
import {
  accountingFigures,
  journalEntry,
  journalNumber,
  journalTypeOf,
  monthsEndingAt,
  type LedgerFact,
} from "./journal";

const row = (over: Partial<CashMovement> = {}): CashMovement => ({
  id: "00000000-0000-4000-8000-00abcdef1234",
  cashboxId: "box",
  branchId: "branch",
  direction: "in",
  kind: "payment",
  method: "cash",
  amountMinor: 5000,
  currency: "SAR",
  sourceType: "payment",
  sourceId: "p",
  occurredOn: "2026-12-10",
  reversesMovementId: null,
  createdBy: "u",
  createdAt: "2026-12-10T08:00:00.000Z",
  ...over,
});
const source = {
  payment: { id: "p", number: "R-1", payerName: "أحمد" },
  createdByName: "سارة",
};
const spent = {
  expense: { description: "فاتورة الكهرباء", categoryName: "فواتير" },
  createdByName: "سارة",
};

describe("journalEntry", () => {
  it("collecting fees debits where the money went and credits the fees", () => {
    const e = journalEntry(row(), source);
    expect(e).toMatchObject({
      type: "fee_collection",
      debit: { kind: "cash" },
      credit: { kind: "fees" },
      reference: "R-1",
      paymentId: "p",
      description: "دفعة من أحمد",
    });
    expect(
      journalEntry(row({ method: "bankak_sdg" }), source).debit.kind,
    ).toBe("bank");
    expect(
      journalEntry(row({ method: "payroll_deduction" }), source).debit.kind,
    ).toBe("payroll");
  });

  it.each(["payment_reversal", "refund"] as const)(
    "%s is the other way round",
    (kind) => {
      const e = journalEntry(row({ kind, direction: "out" }), source);
      expect(e.debit.kind).toBe("fees");
      expect(e.credit.kind).toBe("cash");
    },
  );

  it("an expense debits its category, and its cancellation credits it", () => {
    const base = { sourceType: "expense", sourceId: "e" } as const;
    const e = journalEntry(
      row({ ...base, kind: "expense", direction: "out", method: "bank_transfer" }),
      spent,
    );
    expect(e.debit).toEqual({ kind: "expense", name: "فواتير" });
    expect(e.credit.kind).toBe("bank");
    expect(e.paymentId).toBeNull();
    const back = journalEntry(
      row({ ...base, kind: "expense_reversal", direction: "in" }),
      spent,
    );
    expect(back.type).toBe("expense_cancellation");
    expect(back.credit).toEqual({ kind: "expense", name: "فواتير" });
  });

  it("numbers an entry from its id, and files unknown kinds under «أخرى»", () => {
    expect(journalNumber(row().id, "2026-12-10")).toBe("JE-2026-ABCDEF1234");
    expect(journalTypeOf("opening")).toBe("other");
  });
});

describe("accountingFigures", () => {
  const fact = (over: Partial<LedgerFact> = {}): LedgerFact => ({
    currency: "SAR",
    kind: "payment",
    direction: "in",
    method: "cash",
    amountMinor: 1000,
    occurredOn: "2026-12-10",
    category: null,
    ...over,
  });
  const figures = (facts: LedgerFact[], currencies = ["SAR"]) =>
    accountingFigures({
      period: { from: "2026-12-01", to: "2026-12-31" },
      today: "2026-12-20",
      currencies,
      facts,
      handedOver: [
        { currency: "SAR", amountMinor: 300 },
        { currency: "USD", amountMinor: 9 },
      ],
    });
  const rent = { id: "c1", name: "إيجار" };

  it("counts the period alone, takes back what was cancelled, and nets", () => {
    const [f] = figures([
      fact(),
      fact({ kind: "refund", direction: "out", amountMinor: 200 }),
      fact({ occurredOn: "2026-11-30", amountMinor: 7000 }),
      fact({ kind: "expense", direction: "out", amountMinor: 900, category: rent }),
      fact({
        kind: "expense_reversal",
        amountMinor: 400,
        category: rent,
      }),
    ]);
    expect(f).toMatchObject({
      collectedMinor: 800,
      spentMinor: 500,
      netMinor: 300,
      handedOverMinor: 300,
      expenses: [{ name: "إيجار", amountMinor: 500, percent: 100 }],
    });
    expect(f?.monthly).toHaveLength(12);
    expect(f?.monthly.at(-1)).toEqual({
      month: "2026-12",
      collectedMinor: 800,
      spentMinor: 500,
    });
    expect(f?.monthly.at(-2)?.collectedMinor).toBe(7000);
  });

  it("the bank is cumulative, and holds neither cash nor payroll deductions", () => {
    const [f] = figures([
      fact(),
      fact({ method: "payroll_deduction" }),
      fact({ method: "bank_transfer", occurredOn: "2025-01-01", amountMinor: 50 }),
      fact({ method: "card", amountMinor: 30 }),
      fact({ kind: "expense", direction: "out", method: "bank_transfer", amountMinor: 20 }),
    ]);
    expect(f?.bankMinor).toBe(60);
  });

  it("never adds two currencies, and shows a branch's currency with nothing in it", () => {
    const all = figures([fact({ currency: "USD" })], ["SAR"]);
    expect(all.map((f) => [f.currency, f.collectedMinor])).toEqual([
      ["SAR", 0],
      ["USD", 1000],
    ]);
  });

  it("lists months across a new year", () => {
    expect(monthsEndingAt("2027-02-03", 3)).toEqual([
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });
});
