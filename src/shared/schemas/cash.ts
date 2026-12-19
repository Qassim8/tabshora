import { z } from "zod";
import {
  archiveFields,
  auditFields,
  CurrencyCode,
  Id,
  IsoDate,
  IsoDateTime,
  MinorAmount,
  systemKeys,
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

/** Append-only cash ledger. */
export const CashMovement = z.object({
  id: Id,
  cashboxId: Id,
  branchId: Id,
  direction: CashDirection,
  kind: CashMovementKind,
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

export const ExpenseCategory = z.object({
  id: Id,
  name: z.string().min(1),
  ...auditFields,
  ...archiveFields,
});
export type ExpenseCategory = z.infer<typeof ExpenseCategory>;

export const ExpenseStatus = z.enum(["recorded", "cancelled"]);
export type ExpenseStatus = z.infer<typeof ExpenseStatus>;

export const Expense = z.object({
  id: Id,
  branchId: Id,
  cashboxId: Id,
  categoryId: Id,
  date: IsoDate,
  amountMinor: MinorAmount.positive(),
  currency: CurrencyCode,
  method: PaymentMethod,
  payee: z.string().nullable(),
  description: z.string().min(1),
  attachmentId: Id.nullable(),
  status: ExpenseStatus,
  /** Cancelling never deletes: reason/by/at + a reversing cash movement, as Payment. */
  cancelReason: z.string().nullable(),
  cancelledBy: Id.nullable(),
  cancelledAt: IsoDateTime.nullable(),
  ...auditFields,
});
export type Expense = z.infer<typeof Expense>;

export const CreateExpenseInput = Expense.omit({
  ...systemKeys,
  status: true,
  cancelReason: true,
  cancelledBy: true,
  cancelledAt: true,
});
export type CreateExpenseInput = z.infer<typeof CreateExpenseInput>;

export const CashClosing = z.object({
  id: Id,
  cashboxId: Id,
  date: IsoDate,
  currency: CurrencyCode,
  openingMinor: MinorAmount,
  inMinor: MinorAmount,
  outMinor: MinorAmount,
  expectedMinor: MinorAmount,
  actualMinor: MinorAmount,
  differenceMinor: MinorAmount,
  notes: z.string().nullable(),
  closedBy: Id,
  closedAt: IsoDateTime,
});
export type CashClosing = z.infer<typeof CashClosing>;
