import { z } from "zod";
import {
  Id,
  IsoDate,
  PaymentMethod,
  type CreatePaymentInput,
} from "@/shared/schemas";
import {
  BANKAK_CURRENCY,
  bankakEquivalentMinor,
  normalizeBankakRef,
  parseBankakRate,
} from "@/shared/bankak";
import {
  formatMoney,
  money,
  normalizeDecimalInput,
  toMinor,
} from "@/shared/money";

/** The choices the collector sees; «مختلط» splits into lines. */
export const PaymentMode = z.enum([
  "cash",
  "bank_transfer",
  "bankak_sdg",
  "mixed",
  "payroll_deduction",
]);
export type PaymentMode = z.infer<typeof PaymentMode>;

export const paymentModeLabels: Record<PaymentMode, string> = {
  cash: "نقداً",
  bank_transfer: "تحويل بنكي",
  bankak_sdg: "تحويل بنكك (جنيه سوداني)",
  mixed: "مختلط",
  payroll_deduction: "خصم من الراتب",
};

export const ReceivePaymentValues = z.object({
  amountMinor: z.int().positive().nullable(),
  mode: PaymentMode,
  reference: z.string().trim().max(60, "60 حرفاً على الأكثر"),
  attachmentId: Id.nullable(),
  mixed: z.array(
    z.object({
      method: PaymentMethod,
      amountMinor: z.int().positive().nullable(),
    }),
  ),
  receivedOn: IsoDate,
  notes: z.string().trim().max(200, "200 حرف على الأكثر"),
  /** Bankak: the pounds as typed (major units), and the rate as typed. */
  pounds: z.string(),
  rate: z.string(),
  /** Bankak: the collector typed the equivalent, so it is not recomputed. */
  equivalentEdited: z.boolean(),
});
export type ReceivePaymentValues = z.infer<typeof ReceivePaymentValues>;

/** What the rules need to know besides the values (from the payment draft). */
export type PaymentCheckContext = {
  currency: string;
  /** Everything still open: the most a payment may be without credit. */
  remainingMinor: number;
  /** refundPolicy = family_credit: an excess becomes the payer's credit. */
  allowCredit: boolean;
  payerName: string;
  today: IsoDate;
  canBackdate: boolean;
};

const fmt = (amountMinor: number, currency: string) =>
  formatMoney(money(amountMinor, currency));

export const mixedTotal = (v: Pick<ReceivePaymentValues, "mixed">) =>
  v.mixed.reduce((s, l) => s + (l.amountMinor ?? 0), 0);

/**
 * Mixed lines minus the amount: 0 = they match; negative = still missing.
 * null while the amount is empty.
 */
export function mixedDifference(
  v: Pick<ReceivePaymentValues, "mixed" | "amountMinor">,
): number | null {
  return v.amountMinor === null ? null : mixedTotal(v) - v.amountMinor;
}

type Issue = { path: (string | number)[]; message: string };

/** The rules, with messages that say what to do (DEC-028). */
export function paymentIssues(
  v: ReceivePaymentValues,
  ctx: PaymentCheckContext,
): Issue[] {
  const out: Issue[] = [];
  if (v.mode === "bankak_sdg") {
    if (poundsMinorOf(v.pounds) === null)
      out.push({
        path: ["pounds"],
        message: "اكتب المبلغ المحوَّل بالجنيه السوداني",
      });
    if (parseBankakRate(v.rate) === null)
      out.push({
        path: ["rate"],
        message: "اكتب سعر الجنيه مقابل العملة (عدد أكبر من صفر)",
      });
    if (normalizeBankakRef(v.reference) === "")
      out.push({ path: ["reference"], message: "اكتب رقم عملية بنكك" });
  }
  if (v.amountMinor === null)
    out.push({ path: ["amountMinor"], message: "اكتب المبلغ المستلم" });
  else if (v.amountMinor > ctx.remainingMinor && !ctx.allowCredit)
    out.push({
      path: ["amountMinor"],
      message:
        ctx.remainingMinor === 0
          ? `لا متبقٍ على ${ctx.payerName}، فلا يُستلم منه مبلغ الآن`
          : `المبلغ أكبر من المتبقي على ${ctx.payerName} (${fmt(ctx.remainingMinor, ctx.currency)}). اكتب مبلغاً لا يزيد عليه`,
    });

  if (v.mode === "mixed") {
    if (v.mixed.length < 2)
      out.push({ path: ["mixed"], message: "أضف طريقتين على الأقل" });
    v.mixed.forEach((l, i) => {
      if (l.amountMinor === null)
        out.push({
          path: ["mixed", i, "amountMinor"],
          message: "اكتب مبلغ هذه الطريقة",
        });
    });
    const diff = mixedDifference(v);
    if (diff !== null && diff !== 0 && v.mixed.every((l) => l.amountMinor))
      out.push({
        path: ["mixed"],
        message:
          diff < 0
            ? `ينقص ${fmt(-diff, ctx.currency)} ليساوي مجموعُ الطرق المبلغ`
            : `مجموع الطرق يزيد على المبلغ بـ ${fmt(diff, ctx.currency)}`,
      });
  }

  if (v.receivedOn > ctx.today)
    out.push({
      path: ["receivedOn"],
      message: "لا يُختار تاريخ بعد اليوم",
    });
  else if (v.receivedOn < ctx.today && !ctx.canBackdate)
    out.push({
      path: ["receivedOn"],
      message: "التسجيل بتاريخ سابق للمحاسب فقط؛ اترك تاريخ اليوم",
    });
  return out;
}

/** The form schema for one payer and currency (null while loading). */
export function receivePaymentSchema(ctx: PaymentCheckContext | null) {
  return ReceivePaymentValues.superRefine((v, z) => {
    if (!ctx) {
      z.addIssue({ code: "custom", path: ["amountMinor"], message: "انتظر تحميل البيانات" });
      return;
    }
    for (const i of paymentIssues(v, ctx))
      z.addIssue({ code: "custom", path: i.path, message: i.message });
  });
}

/**
 * The pounds as minor units, or null when empty or not a number of pounds
 * (extra decimals are refused, never rounded).
 */
export function poundsMinorOf(text: string): number | null {
  const t = normalizeDecimalInput(text);
  if (t === "") return null;
  try {
    const minor = toMinor(t, BANKAK_CURRENCY);
    return minor > 0 ? minor : null;
  } catch {
    return null;
  }
}

/** The equivalent the pounds and the rate give now, null while unusable. */
export function bankakEquivalentOf(
  v: Pick<ReceivePaymentValues, "pounds" | "rate">,
  currency: string,
): number | null {
  const pounds = poundsMinorOf(v.pounds);
  return pounds === null
    ? null
    : bankakEquivalentMinor(pounds, v.rate, currency);
}

export const emptyPaymentValues = (
  today: IsoDate,
  lastBankakRate: string | null = null,
): ReceivePaymentValues => ({
  amountMinor: null,
  mode: "cash",
  reference: "",
  attachmentId: null,
  mixed: [
    { method: "cash", amountMinor: null },
    { method: "bank_transfer", amountMinor: null },
  ],
  receivedOn: today,
  notes: "",
  pounds: "",
  rate: lastBankakRate ?? "",
  equivalentEdited: false,
});

/**
 * What to put in the amount when the sheet opens right after registration:
 * what is already due, else the next instalment, else all that is left
 * (a family with no payment dates). null when nothing is owed.
 */
export function suggestedFirstMinor(o: {
  overdueMinor: number;
  nextDue: { amountMinor: number } | null;
  remainingMinor: number;
}): number | null {
  if (o.overdueMinor > 0) return Math.min(o.overdueMinor, o.remainingMinor);
  if (o.nextDue) return Math.min(o.nextDue.amountMinor, o.remainingMinor);
  return o.remainingMinor > 0 ? o.remainingMinor : null;
}

/** The service request: approved at once (the draft is not shown here). */
export function toCreatePaymentInput(
  v: ReceivePaymentValues,
  target: {
    idempotencyKey: Id;
    familyAccountId: Id;
    cashboxId: Id;
    currency: string;
  },
): CreatePaymentInput {
  const amount = v.amountMinor ?? 0;
  const line = (
    method: PaymentMethod,
    amountMinor: number,
    extra: {
      reference?: string;
      attachmentId?: Id | null;
      foreign?: { amountMinor: number; rate: string } | null;
    } = {},
  ) => ({
    method,
    currency: target.currency,
    amountMinor,
    reference: extra.reference?.trim() || null,
    attachmentId: extra.attachmentId ?? null,
    foreign: extra.foreign
      ? { currency: BANKAK_CURRENCY, ...extra.foreign }
      : null,
  });
  const lines =
    v.mode === "mixed"
      ? v.mixed.map((l) => line(l.method, l.amountMinor ?? 0))
      : v.mode === "bankak_sdg"
        ? [
            line("bankak_sdg", amount, {
              reference: normalizeBankakRef(v.reference),
              attachmentId: v.attachmentId,
              foreign: {
                amountMinor: poundsMinorOf(v.pounds) ?? 0,
                rate: parseBankakRate(v.rate) ?? v.rate,
              },
            }),
          ]
      : v.mode === "bank_transfer"
        ? [
            line("bank_transfer", amount, {
              reference: v.reference,
              attachmentId: v.attachmentId,
            }),
          ]
        : [line(v.mode, amount)];
  return {
    ...target,
    receivedOn: v.receivedOn,
    notes: v.notes.trim() || null,
    lines,
    totalMinor: amount,
    approve: true,
  };
}
