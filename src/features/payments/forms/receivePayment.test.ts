import { describe, expect, it } from "vitest";
import {
  emptyPaymentValues,
  mixedDifference,
  paymentIssues,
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
      { method: "cash", currency: "SAR", amountMinor: 100000, reference: null, attachmentId: null },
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
