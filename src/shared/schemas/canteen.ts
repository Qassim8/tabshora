/**
 * «المقصف» (DEC-049): what the school canteen took each day, in paper notes
 * and coins, and what was bought for it. Its own account: none of it is in
 * the expenses, the school's reports or the journal.
 */
import { z } from "zod";
import {
  auditFields,
  CurrencyCode,
  Id,
  IsoDate,
  IsoDateTime,
  MinorAmount,
} from "./common";

export const CanteenStatus = z.enum(["recorded", "cancelled"]);
export type CanteenStatus = z.infer<typeof CanteenStatus>;

/** Cancelling never deletes: the row stays with who, when and why. */
const cancelFields = {
  status: CanteenStatus,
  cancelReason: z.string().nullable(),
  cancelledBy: Id.nullable(),
  cancelledAt: IsoDateTime.nullable(),
};

const Notes = z.string().trim().max(200, "الملاحظة أطول من 200 حرف");
const Description = z
  .string()
  .trim()
  .min(3, "اكتب ما اشتريته (3 أحرف فأكثر)")
  .max(200, "الوصف أطول من 200 حرف");

/** canteen_revenues: one live row per branch and day (partial unique index). */
export const CanteenRevenue = z.object({
  id: Id,
  branchId: Id,
  date: IsoDate,
  currency: CurrencyCode,
  /** «الورق»: the notes counted that day. */
  paperMinor: MinorAmount.nonnegative(),
  /** «الحديد»: the coins counted that day. */
  coinsMinor: MinorAmount.nonnegative(),
  notes: z.string().nullable(),
  ...cancelFields,
  ...auditFields,
});
export type CanteenRevenue = z.infer<typeof CanteenRevenue>;

/** canteen_purchases: one row per invoice; a week usually has several. */
export const CanteenPurchase = z.object({
  id: Id,
  branchId: Id,
  date: IsoDate,
  currency: CurrencyCode,
  amountMinor: MinorAmount.positive(),
  description: Description,
  ...cancelFields,
  ...auditFields,
});
export type CanteenPurchase = z.infer<typeof CanteenPurchase>;

const revenueFields = z.object({
  date: IsoDate,
  paperMinor: MinorAmount.nonnegative("مبلغ الورق لا يكون سالباً"),
  coinsMinor: MinorAmount.nonnegative("مبلغ الحديد لا يكون سالباً"),
  notes: Notes.nullable().default(null),
});
const someMoney = (v: { paperMinor: number; coinsMinor: number }) =>
  v.paperMinor + v.coinsMinor > 0;
const SOME_MONEY = "اكتب مبلغ الورق أو مبلغ الحديد";

export const CreateCanteenRevenueInput = revenueFields
  .extend({ branchId: Id })
  .refine(someMoney, SOME_MONEY);
export type CreateCanteenRevenueInput = z.input<
  typeof CreateCanteenRevenueInput
>;
export const UpdateCanteenRevenueInput = revenueFields.refine(
  someMoney,
  SOME_MONEY,
);
export type UpdateCanteenRevenueInput = z.input<
  typeof UpdateCanteenRevenueInput
>;

export const UpdateCanteenPurchaseInput = z.object({
  date: IsoDate,
  amountMinor: MinorAmount.positive("اكتب مبلغ الفاتورة"),
  description: Description,
});
export type UpdateCanteenPurchaseInput = z.infer<
  typeof UpdateCanteenPurchaseInput
>;
export const CreateCanteenPurchaseInput = UpdateCanteenPurchaseInput.extend({
  branchId: Id,
});
export type CreateCanteenPurchaseInput = z.infer<
  typeof CreateCanteenPurchaseInput
>;

export const CancelCanteenInput = z.object({
  reason: z.string().trim().min(3, "اكتب سبب الإلغاء"),
});
export type CancelCanteenInput = z.infer<typeof CancelCanteenInput>;

/* ---------- views ---------- */

/** What the caller may do to a row now (the service enforces the same). */
const rowView = {
  createdByName: z.string(),
  canEdit: z.boolean(),
  canCancel: z.boolean(),
};
export const CanteenRevenueItem = CanteenRevenue.extend(rowView);
export type CanteenRevenueItem = z.infer<typeof CanteenRevenueItem>;
export const CanteenPurchaseItem = CanteenPurchase.extend(rowView);
export type CanteenPurchaseItem = z.infer<typeof CanteenPurchaseItem>;

/** The figures of one currency; the cancelled rows are never counted. */
export const CanteenTotals = z.object({
  currency: CurrencyCode,
  paperMinor: z.int(),
  coinsMinor: z.int(),
  /** Paper and coins together. */
  revenueMinor: z.int(),
  purchasesMinor: z.int(),
  /** Revenue − purchases; below 0 when more was bought than sold. */
  netMinor: z.int(),
  purchaseCount: z.int().nonnegative(),
});
export type CanteenTotals = z.infer<typeof CanteenTotals>;

/** One week, Saturday to Thursday. */
export const CanteenWeek = z.object({
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
  /** The one branch looked at and its currency; null for several. */
  branch: z.object({ id: Id, currency: CurrencyCode }).nullable(),
  /** By day; the cancelled are among them. */
  revenues: z.array(CanteenRevenueItem),
  purchases: z.array(CanteenPurchaseItem),
  totals: z.array(CanteenTotals),
});
export type CanteenWeek = z.infer<typeof CanteenWeek>;

export const CanteenSummary = z.object({
  from: IsoDate,
  to: IsoDate,
  totals: z.array(CanteenTotals),
});
export type CanteenSummary = z.infer<typeof CanteenSummary>;

/** A row of the report is one day, or one month of a longer period. */
export const CanteenReportStep = z.enum(["day", "month"]);
export type CanteenReportStep = z.infer<typeof CanteenReportStep>;

/** «تقرير المقصف» (DEC-050): a period's figures and where they came from. */
export const CanteenReport = z.object({
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
  step: CanteenReportStep,
  totals: z.array(
    CanteenTotals.extend({
      /** Oldest first; a day or month with nothing recorded is left out. */
      rows: z.array(
        CanteenTotals.extend({
          /** The day, or the first day of the month. */
          start: IsoDate,
        }),
      ),
    }),
  ),
  /** The invoices behind the figures, by day; none when a row is a month. */
  purchases: z.array(
    CanteenPurchase.pick({
      id: true,
      branchId: true,
      date: true,
      currency: true,
      amountMinor: true,
      description: true,
    }),
  ),
});
export type CanteenReport = z.infer<typeof CanteenReport>;
