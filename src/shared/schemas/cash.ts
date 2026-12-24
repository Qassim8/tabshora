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
 * line and expense writes one, whatever its method. The journal, the reports
 * and the accounting overview are all read from it (DEC-048, DEC-050).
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
   * Cancelling never deletes: reason/by/at + a reversing movement, on the
   * day it is cancelled (`cancelledOn`).
   */
  cancelReason: z.string().nullable(),
  cancelledBy: Id.nullable(),
  cancelledAt: IsoDateTime.nullable(),
  cancelledOn: IsoDate.nullable(),
  ...auditFields,
});
export type Expense = z.infer<typeof Expense>;

export const CreateExpenseInput = z.object({
  branchId: Id,
  categoryId: Id,
  amountMinor: MinorAmount.positive("اكتب مبلغ المصروف"),
  description: ExpenseDescription,
  method: ExpenseMethod.default("cash"),
  /** Today unless an earlier day is chosen. */
  date: IsoDate,
});
export type CreateExpenseInput = z.input<typeof CreateExpenseInput>;

export const UpdateExpenseInput = CreateExpenseInput.omit({ branchId: true });
export type UpdateExpenseInput = z.input<typeof UpdateExpenseInput>;

export const CancelExpenseInput = z.object({
  reason: z.string().trim().min(3, "اكتب سبب الإلغاء"),
});
export type CancelExpenseInput = z.infer<typeof CancelExpenseInput>;
