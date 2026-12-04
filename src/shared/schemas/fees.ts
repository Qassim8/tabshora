import { z } from "zod";
import {
  archiveFields,
  auditFields,
  CurrencyCode,
  DecimalString,
  Id,
  IsoDate,
  IsoDateTime,
  MinorAmount,
  systemKeys,
} from "./common";
import { RateSnapshot } from "./school";

export const FeeItemKind = z.enum([
  "tuition",
  "registration",
  "books",
  "uniform",
  "activities",
  "transport",
  "other",
]);
export type FeeItemKind = z.infer<typeof FeeItemKind>;

export const FeeItem = z.object({
  id: Id,
  name: z.string().min(1),
  kind: FeeItemKind,
  ...auditFields,
  ...archiveFields,
});
export type FeeItem = z.infer<typeof FeeItem>;

export const CreateFeeItemInput = FeeItem.omit({
  ...systemKeys,
  archivedAt: true,
});
export type CreateFeeItemInput = z.infer<typeof CreateFeeItemInput>;

export const FeePlan = z.object({
  id: Id,
  name: z.string().min(1),
  academicYearId: Id,
  branchId: Id,
  /** null = applies to every grade in the branch. */
  gradeId: Id.nullable(),
  currency: CurrencyCode,
  ...auditFields,
  ...archiveFields,
});
export type FeePlan = z.infer<typeof FeePlan>;

export const FeePlanInstallment = z.object({
  id: Id,
  feePlanId: Id,
  feeItemId: Id,
  label: z.string().min(1),
  amountMinor: MinorAmount.positive(),
  dueDate: IsoDate,
  order: z.int().min(1),
  ...auditFields,
});
export type FeePlanInstallment = z.infer<typeof FeePlanInstallment>;

/** Stored lifecycle only; paid/partial/due/overdue is derived. */
export const ChargeLifecycle = z.enum(["active", "cancelled"]);

/** One amount a student owes. `amountMinor` is the gross amount. */
export const StudentCharge = z.object({
  id: Id,
  studentId: Id,
  enrollmentId: Id,
  branchId: Id,
  feeItemId: Id,
  feePlanInstallmentId: Id.nullable(),
  description: z.string().min(1),
  amountMinor: MinorAmount.positive(),
  currency: CurrencyCode,
  dueDate: IsoDate,
  lifecycle: ChargeLifecycle,
  cancelReason: z.string().nullable(),
  cancelledBy: Id.nullable(),
  cancelledAt: IsoDateTime.nullable(),
  ...auditFields,
});
export type StudentCharge = z.infer<typeof StudentCharge>;

export const AdjustmentKind = z.enum([
  "sibling",
  "staff_child",
  "scholarship",
  "manual",
  "late_fee",
]);
export type AdjustmentKind = z.infer<typeof AdjustmentKind>;

/**
 * Discount (negative) or surcharge (positive) on a charge, in the charge's
 * currency. Net due = charge.amountMinor + sum(adjustments).
 */
export const ChargeAdjustment = z.object({
  id: Id,
  chargeId: Id,
  kind: AdjustmentKind,
  amountMinor: MinorAmount.refine((n) => n !== 0, "المبلغ لا يكون صفراً"),
  reason: z.string().min(1),
  createdBy: Id,
  createdAt: IsoDateTime,
  approvedBy: Id.nullable(),
});
export type ChargeAdjustment = z.infer<typeof ChargeAdjustment>;

export const CreateChargeAdjustmentInput = ChargeAdjustment.pick({
  chargeId: true,
  kind: true,
  amountMinor: true,
  reason: true,
});
export type CreateChargeAdjustmentInput = z.infer<
  typeof CreateChargeAdjustmentInput
>;

export const CancelChargeInput = z.object({
  reason: z.string().trim().min(3),
});
export type CancelChargeInput = z.infer<typeof CancelChargeInput>;

export const PaymentStatus = z.enum([
  "draft",
  "approved",
  "cancelled",
  "refunded",
]);
export type PaymentStatus = z.infer<typeof PaymentStatus>;

export const PaymentMethod = z.enum([
  "cash",
  "bank_transfer",
  "card",
  "cheque",
]);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

/** Receipt voucher (سند قبض). */
export const Payment = z.object({
  id: Id,
  /** Assigned on approval only; per-branch sequence, never reused. */
  number: z.string().nullable(),
  branchId: Id,
  studentId: Id,
  cashboxId: Id,
  status: PaymentStatus,
  currency: CurrencyCode,
  /** Copy of the rate from `currency` to the school reference currency. */
  exchangeRate: RateSnapshot.nullable(),
  receivedOn: IsoDate,
  notes: z.string().nullable(),
  idempotencyKey: Id,
  approvedBy: Id.nullable(),
  approvedAt: IsoDateTime.nullable(),
  cancelReason: z.string().nullable(),
  cancelledBy: Id.nullable(),
  cancelledAt: IsoDateTime.nullable(),
  ...auditFields,
});
export type Payment = z.infer<typeof Payment>;

export const PaymentLine = z.object({
  id: Id,
  paymentId: Id,
  method: PaymentMethod,
  currency: CurrencyCode,
  amountMinor: MinorAmount.positive(),
  /** Set when line currency differs from the charge currency. */
  rateToChargeCurrency: DecimalString.nullable(),
  convertedAmountMinor: MinorAmount.nullable(),
  reference: z.string().nullable(),
  attachmentId: Id.nullable(),
});
export type PaymentLine = z.infer<typeof PaymentLine>;

/**
 * Part of a payment applied to a charge, in the charge currency.
 * Reversals are new negative rows pointing at the original.
 */
export const PaymentAllocation = z.object({
  id: Id,
  paymentId: Id,
  chargeId: Id,
  amountMinor: MinorAmount.refine((n) => n !== 0),
  reversesAllocationId: Id.nullable(),
  createdBy: Id,
  createdAt: IsoDateTime,
});
export type PaymentAllocation = z.infer<typeof PaymentAllocation>;

export const CreatePaymentInput = z.object({
  /** Generated by the client; a repeated key returns the same payment. */
  idempotencyKey: Id,
  studentId: Id,
  cashboxId: Id,
  currency: CurrencyCode,
  receivedOn: IsoDate,
  notes: z.string().nullable(),
  lines: z
    .array(
      PaymentLine.pick({
        method: true,
        currency: true,
        amountMinor: true,
        reference: true,
      }),
    )
    .min(1),
  /** Omit to use the suggested oldest-first allocation. */
  allocations: z
    .array(z.object({ chargeId: Id, amountMinor: MinorAmount.positive() }))
    .optional(),
  /** true = approve immediately (assigns number). */
  approve: z.boolean(),
});
export type CreatePaymentInput = z.infer<typeof CreatePaymentInput>;

export const CancelPaymentInput = z.object({
  reason: z.string().trim().min(3),
});
export type CancelPaymentInput = z.infer<typeof CancelPaymentInput>;
