import { z } from "zod";
import { canteenDateProblem } from "@/shared/canteen";
import {
  IsoDate,
  type CanteenPurchase,
  type CanteenRevenue,
  type UpdateCanteenPurchaseInput,
  type UpdateCanteenRevenueInput,
} from "@/shared/schemas";

/** Messages say what to do (DEC-028). */
const canteenDate = (today: IsoDate) =>
  IsoDate.superRefine((d, ctx) => {
    const message = canteenDateProblem(d, today);
    if (message) ctx.addIssue({ code: "custom", message });
  });

/* ---------- a day's revenue ---------- */

export const revenueSchema = (today: IsoDate) =>
  z
    .object({
      date: canteenDate(today),
      /** Empty means none of it: a day may be all paper. */
      paperMinor: z.int().nullable(),
      coinsMinor: z.int().nullable(),
      notes: z.string().max(200, "الملاحظة أطول من 200 حرف"),
    })
    .refine((v) => (v.paperMinor ?? 0) + (v.coinsMinor ?? 0) > 0, {
      path: ["paperMinor"],
      message: "اكتب مبلغ الورق أو مبلغ الحديد",
    });
export type RevenueValues = z.infer<ReturnType<typeof revenueSchema>>;

export const revenueValuesOf = (
  date: IsoDate,
  row?: CanteenRevenue,
): RevenueValues => ({
  date: row?.date ?? date,
  paperMinor: row?.paperMinor ?? null,
  coinsMinor: row?.coinsMinor ?? null,
  notes: row?.notes ?? "",
});

export const toRevenueInput = (v: RevenueValues): UpdateCanteenRevenueInput => ({
  date: v.date,
  paperMinor: v.paperMinor ?? 0,
  coinsMinor: v.coinsMinor ?? 0,
  notes: v.notes.trim() || null,
});

/* ---------- an invoice ---------- */

export const purchaseSchema = (today: IsoDate) =>
  z
    .object({
      amountMinor: z.int().nullable(),
      description: z
        .string()
        .trim()
        .min(3, "اكتب ما اشتريته (3 أحرف فأكثر)")
        .max(200, "الوصف أطول من 200 حرف"),
      date: canteenDate(today),
    })
    .refine((v) => (v.amountMinor ?? 0) > 0, {
      path: ["amountMinor"],
      message: "اكتب مبلغ الفاتورة",
    });
export type PurchaseValues = z.infer<ReturnType<typeof purchaseSchema>>;

export const purchaseValuesOf = (
  date: IsoDate,
  row?: CanteenPurchase,
): PurchaseValues => ({
  amountMinor: row?.amountMinor ?? null,
  description: row?.description ?? "",
  date: row?.date ?? date,
});

export const toPurchaseInput = (
  v: PurchaseValues,
): UpdateCanteenPurchaseInput => ({
  date: v.date,
  amountMinor: v.amountMinor ?? 0,
  description: v.description.trim(),
});
