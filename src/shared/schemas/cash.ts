import { z } from "zod";
import {
  archiveFields,
  auditFields,
  CurrencyCode,
  Id,
  IsoDate,
  IsoDateTime,
  MinorAmount,
} from "./common";
import { PaymentMethod } from "./fees";

export const Cashbox = z.object({
  id: Id,
  branchId: Id,
  name: z.string().min(1),
  currency: CurrencyCode,
  methods: z.array(PaymentMethod).min(1),
  ...auditFields,
  ...archiveFields,
});
export type Cashbox = z.infer<typeof Cashbox>;

export const CashMovementKind = z.enum([
  "payment",
  "payment_reversal",
  /** Money given back from a receipt (refundPolicy = manual). */
  "refund",
  "expense",
  "expense_reversal",
  "opening",
  "adjustment",
]);
export type CashMovementKind = z.infer<typeof CashMovementKind>;

export const CashDirection = z.enum(["in", "out"]);

/**
 * Append-only cash ledger, one row per money line (DEC-030). Every receipt
 * line and expense writes one, whatever its method; only `method = cash`
 * is money in the drawer: the day's expected cash and its closing count
 * those alone, the rest is listed as «غير نقدي».
 */
export const CashMovement = z.object({
  id: Id,
  cashboxId: Id,
  branchId: Id,
  direction: CashDirection,
  kind: CashMovementKind,
  method: PaymentMethod,
  amountMinor: MinorAmount.positive(),
  currency: CurrencyCode,
  sourceType: z.enum(["payment", "expense", "closing", "manual"]),
  sourceId: Id.nullable(),
  /** The cash day it belongs to; never a closed day (DEC-030). */
  occurredOn: IsoDate,
  reversesMovementId: Id.nullable(),
  createdBy: Id,
  createdAt: IsoDateTime,
});
export type CashMovement = z.infer<typeof CashMovement>;

/** expense_categories: school-wide, by name only; a used one is archived, never deleted. */
export const ExpenseCategory = z.object({
  id: Id,
  name: z.string().trim().min(2).max(40),
  ...auditFields,
  ...archiveFields,
});
export type ExpenseCategory = z.infer<typeof ExpenseCategory>;

export const ExpenseCategoryInput = z.object({
  name: z
    .string()
    .trim()
    .min(2, "اكتب اسم التصنيف (حرفان فأكثر)")
    .max(40, "اسم التصنيف أطول من 40 حرفاً"),
});
export type ExpenseCategoryInput = z.infer<typeof ExpenseCategoryInput>;

/** The default categories of a new school (DEC-030). */
export const DEFAULT_EXPENSE_CATEGORIES = [
  "فواتير وخدمات",
  "إيجار",
  "مواد تموينية",
  "صيانة",
  "قرطاسية",
  "رواتب",
] as const;

/** «نقداً من الصندوق» leaves the drawer; «تحويل/بنك» does not. */
export const ExpenseMethod = z.enum(["cash", "bank_transfer"]);
export type ExpenseMethod = z.infer<typeof ExpenseMethod>;

export const ExpenseStatus = z.enum(["recorded", "cancelled"]);
export type ExpenseStatus = z.infer<typeof ExpenseStatus>;

const ExpenseDescription = z
  .string()
  .trim()
  .min(3, "اكتب وصفاً من 3 أحرف فأكثر")
  .max(200, "الوصف أطول من 200 حرف");

/** expenses: no attachments, approvals or limits in this version (DEC-030). */
export const Expense = z.object({
  id: Id,
  branchId: Id,
  cashboxId: Id,
  categoryId: Id,
  date: IsoDate,
  amountMinor: MinorAmount.positive(),
  currency: CurrencyCode,
  method: ExpenseMethod,
  description: ExpenseDescription,
  status: ExpenseStatus,
  /**
   * Cancelling never deletes: reason/by/at + a reversing movement. Before
   * the day is closed it lands on the expense's own day; after, on the
   * current open day (`cancelledOn`).
   */
  cancelReason: z.string().nullable(),
  cancelledBy: Id.nullable(),
  cancelledAt: IsoDateTime.nullable(),
  cancelledOn: IsoDate.nullable(),
  ...auditFields,
});
export type Expense = z.infer<typeof Expense>;

export const CreateExpenseInput = z.object({
  cashboxId: Id,
  categoryId: Id,
  amountMinor: MinorAmount.positive("اكتب مبلغ المصروف"),
  description: ExpenseDescription,
  method: ExpenseMethod.default("cash"),
  /** Today unless an earlier open day is chosen. */
  date: IsoDate,
});
export type CreateExpenseInput = z.input<typeof CreateExpenseInput>;

export const UpdateExpenseInput = CreateExpenseInput.omit({ cashboxId: true });
export type UpdateExpenseInput = z.input<typeof UpdateExpenseInput>;

export const CancelExpenseInput = z.object({
  reason: z.string().trim().min(3, "اكتب سبب الإلغاء"),
});
export type CancelExpenseInput = z.infer<typeof CancelExpenseInput>;

/** What one cash day holds, frozen into its closing (DEC-030). */
export const CashDaySummary = z.object({
  date: IsoDate,
  currency: CurrencyCode,
  openingMinor: MinorAmount,
  receipts: z.object({
    count: z.int().nonnegative(),
    amountMinor: MinorAmount,
  }),
  /** Receipts cancelled this day (their cash given back). */
  cancelledReceipts: z.object({
    count: z.int().nonnegative(),
    amountMinor: MinorAmount,
  }),
  refunds: z.object({ count: z.int().nonnegative(), amountMinor: MinorAmount }),
  /** Cash expenses net of cancellations written this day. */
  expenses: z.object({
    count: z.int().nonnegative(),
    amountMinor: MinorAmount,
    byCategory: z.array(
      z.object({ categoryId: Id, name: z.string(), amountMinor: MinorAmount }),
    ),
  }),
  /** Cash in/out that is none of the above (opening, adjustment). */
  otherMinor: MinorAmount,
  expectedMinor: MinorAmount,
  /** Not in the drawer: listed, never counted. */
  nonCash: z.array(
    z.object({
      method: PaymentMethod,
      count: z.int().nonnegative(),
      inMinor: MinorAmount,
      outMinor: MinorAmount,
    }),
  ),
});
export type CashDaySummary = z.infer<typeof CashDaySummary>;

/**
 * cash_day_closings: one live row per cashbox and day (one main cashbox per
 * branch). Reopening never deletes: the row keeps who/when/why it was
 * reopened, and closing again writes a new row, so the rows are also the
 * reopen log. Live row = `reopenedAt IS NULL` (partial unique index).
 */
export const CashDayClosing = z.object({
  id: Id,
  cashboxId: Id,
  branchId: Id,
  date: IsoDate,
  currency: CurrencyCode,
  openingMinor: MinorAmount,
  expectedMinor: MinorAmount,
  countedMinor: MinorAmount.nonnegative(),
  /** counted − expected: above 0 a surplus, below 0 a shortage. */
  differenceMinor: MinorAmount,
  handedOverMinor: MinorAmount.nonnegative(),
  /** counted − handed over: the next day's opening. */
  carriedMinor: MinorAmount.nonnegative(),
  notes: z.string().nullable(),
  /** jsonb snapshot; the statement is printed from it. */
  summary: CashDaySummary,
  closedBy: Id,
  closedAt: IsoDateTime,
  reopenedBy: Id.nullable(),
  reopenedAt: IsoDateTime.nullable(),
  reopenReason: z.string().nullable(),
});
export type CashDayClosing = z.infer<typeof CashDayClosing>;

export const CloseCashDayInput = z.object({
  cashboxId: Id,
  date: IsoDate,
  countedMinor: MinorAmount.nonnegative("المبلغ المعدود لا يكون سالباً"),
  handedOverMinor: MinorAmount.nonnegative().default(0),
  notes: z.string().trim().max(300).nullable().default(null),
});
export type CloseCashDayInput = z.input<typeof CloseCashDayInput>;

export const ReopenCashDayInput = z.object({
  reason: z.string().trim().min(3, "اكتب سبب إعادة الفتح"),
});
export type ReopenCashDayInput = z.infer<typeof ReopenCashDayInput>;
