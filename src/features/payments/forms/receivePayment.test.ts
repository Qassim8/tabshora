import { describe, expect, it } from "vitest";
import {
  bankakEquivalentOf,
  emptyPaymentValues,
  mixedDifference,
  paymentIssues,
  suggestedFirstMinor,
  toCreatePaymentInput,
  type PaymentCheckContext,
  type ReceivePaymentValues,
} from "./receivePayment";

const ctx: PaymentCheckContext = {
  currency: "SAR",
  remainingMinor: 500000,
  allowCredit: false,
  payerName: "سعد",
  today: "2026-12-04",
  canBackdate: false,
};
const values = (o: Partial<ReceivePaymentValues> = {}): ReceivePaymentValues => ({
  ...emptyPaymentValues("2026-12-04"),
  amountMinor: 100000,
  ...o,
});
const paths = (v: ReceivePaymentValues, c = ctx) =>
  paymentIssues(v, c).map((i) => i.path.join("."));

describe("receive payment rules", () => {
  it("needs an amount, not above what is left (unless credit)", () => {
    expect(paths(values({ amountMinor: null }))).toEqual(["amountMinor"]);
    const over = paymentIssues(values({ amountMinor: 600000 }), ctx);
    expect(over[0]?.message).toContain("أكبر من المتبقي على سعد");
    expect(paths(values({ amountMinor: 600000 }), { ...ctx, allowCredit: true })).toEqual([]);
  });

  it("mixed lines must add up to the amount, with the difference shown", () => {
    const v = values({
      mode: "mixed",
      mixed: [
        { method: "cash", amountMinor: 60000 },
        { method: "bank_transfer", amountMinor: 30000 },
      ],
    });
    expect(mixedDifference(v)).toBe(-10000);
    const issue = paymentIssues(v, ctx).find((i) => i.path[0] === "mixed");
    expect(issue?.message).toContain("ينقص");
    expect(
      paths({ ...v, mixed: [v.mixed[0]!, { method: "bank_transfer", amountMinor: 40000 }] }),
    ).toEqual([]);
    expect(paths({ ...v, mixed: [v.mixed[0]!] })).toContain("mixed");
  });

  it("a date before today needs the backdate right; after today never", () => {
    expect(paths(values({ receivedOn: "2026-12-03" }))).toEqual(["receivedOn"]);
    expect(paths(values({ receivedOn: "2026-12-03" }), { ...ctx, canBackdate: true })).toEqual([]);
    expect(paths(values({ receivedOn: "2026-12-05" }), { ...ctx, canBackdate: true })).toEqual(["receivedOn"]);
  });

  it("builds the request for each method, approved at once", () => {
    const target = {
      idempotencyKey: "00000000-0000-4000-8000-000000000001",
      familyAccountId: "00000000-0000-4000-8000-000000000002",
      cashboxId: "00000000-0000-4000-8000-000000000003",
      currency: "SAR",
    };
    const cash = toCreatePaymentInput(values({ notes: " قسط يونيو " }), target);
    expect(cash.lines).toEqual([
      { method: "cash", currency: "SAR", amountMinor: 100000, reference: null, attachmentId: null, foreign: null },
    ]);
    expect(cash.notes).toBe("قسط يونيو");
    expect(cash.approve).toBe(true);
    expect(cash.totalMinor).toBe(100000);

    const bank = toCreatePaymentInput(
      values({ mode: "bank_transfer", reference: "TRX-9" }),
      target,
    );
    expect(bank.lines[0]).toMatchObject({ method: "bank_transfer", reference: "TRX-9" });

    const mixed = toCreatePaymentInput(
      values({
        mode: "mixed",
        mixed: [
          { method: "cash", amountMinor: 70000 },
          { method: "bank_transfer", amountMinor: 30000 },
        ],
      }),
      target,
    );
    expect(mixed.lines.map((l) => l.amountMinor)).toEqual([70000, 30000]);

    const payroll = toCreatePaymentInput(values({ mode: "payroll_deduction" }), target);
    expect(payroll.lines[0]?.method).toBe("payroll_deduction");
  });
});

describe("Bankak in pounds (DEC-032)", () => {
  const target = {
    idempotencyKey: "00000000-0000-4000-8000-000000000001",
    familyAccountId: "00000000-0000-4000-8000-000000000002",
    cashboxId: "00000000-0000-4000-8000-000000000003",
    currency: "SAR",
  };
  const bankak = (o: Partial<ReceivePaymentValues> = {}) =>
    values({
      mode: "bankak_sdg",
      pounds: "150000",
      rate: "600",
      reference: "BK 1001",
      amountMinor: 25000,
      ...o,
    });

  it("starts from the last rate", () => {
    expect(emptyPaymentValues("2026-12-04", "612.5").rate).toBe("612.5");
    expect(emptyPaymentValues("2026-12-04").rate).toBe("");
  });

  it("computes the equivalent from the pounds and the rate", () => {
    expect(bankakEquivalentOf({ pounds: "150000", rate: "600" }, "SAR")).toBe(25000);
    expect(bankakEquivalentOf({ pounds: "١٥٠٠٠٠", rate: "٦٠٠" }, "SAR")).toBe(25000);
    expect(bankakEquivalentOf({ pounds: "", rate: "600" }, "SAR")).toBeNull();
    expect(bankakEquivalentOf({ pounds: "150000", rate: "0" }, "SAR")).toBeNull();
    expect(bankakEquivalentOf({ pounds: "150000.555", rate: "600" }, "SAR")).toBeNull();
  });

  it("needs the pounds, the rate and the operation number, each said apart", () => {
    expect(paths(bankak())).toEqual([]);
    expect(paths(bankak({ pounds: "", rate: "x", reference: " " }))).toEqual([
      "pounds",
      "rate",
      "reference",
    ]);
  });

  it("sends one Bankak line: the equivalent as the amount, the pounds beside it", () => {
    const r = toCreatePaymentInput(bankak({ reference: " bk 10-01 " }), target);
    expect(r.lines).toEqual([
      {
        method: "bankak_sdg",
        currency: "SAR",
        amountMinor: 25000,
        reference: "BK1001",
        attachmentId: null,
        foreign: { currency: "SDG", amountMinor: 15000000, rate: "600" },
      },
    ]);
    expect(r.totalMinor).toBe(25000);
  });

  it("keeps the equivalent as typed when it was edited by hand", () => {
    const r = toCreatePaymentInput(
      bankak({ amountMinor: 24900, equivalentEdited: true }),
      target,
    );
    expect(r.lines[0]?.amountMinor).toBe(24900);
    expect(r.lines[0]?.foreign?.amountMinor).toBe(15000000);
  });
});

describe("the first payment after registration", () => {
  it("is what is due, else the next instalment, else all that is left", () => {
    const o = { overdueMinor: 0, nextDue: null, remainingMinor: 0 };
    expect(suggestedFirstMinor({ ...o, overdueMinor: 30000, remainingMinor: 90000 })).toBe(30000);
    expect(
      suggestedFirstMinor({ ...o, nextDue: { amountMinor: 20000 }, remainingMinor: 90000 }),
    ).toBe(20000);
    expect(suggestedFirstMinor({ ...o, remainingMinor: 90000 })).toBe(90000);
  });

  it("never asks for more than is left, and is null when nothing is owed", () => {
    expect(
      suggestedFirstMinor({ overdueMinor: 50000, nextDue: null, remainingMinor: 40000 }),
    ).toBe(40000);
    expect(suggestedFirstMinor({ overdueMinor: 0, nextDue: null, remainingMinor: 0 })).toBeNull();
  });
});

