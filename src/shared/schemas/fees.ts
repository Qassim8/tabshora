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
/** Editing sends the changed fields only (DEC-046). */
export const FeeItemPatch = CreateFeeItemInput.partial().strict();
export type FeeItemPatch = z.infer<typeof FeeItemPatch>;

/* ---------- family account (DEC-024) ---------- */

/**
 * The payer guardian's account: charges are recorded per student, but the
 * balance, the schedule and the payments live here. One per guardian;
 * created with the first student whose payer is that guardian.
 */
export const FamilyAccount = z.object({
  id: Id,
  guardianId: Id,
  /** «رقم ولي الأمر» (DEC-053): given once by the service, `P-00125`. */
  payerNumber: z.string(),
  notes: z.string().nullable(),
  ...auditFields,
});
export type FamilyAccount = z.infer<typeof FamilyAccount>;

/** Stored lifecycle only; paid/remaining is derived. */
export const ChargeLifecycle = z.enum(["active", "cancelled"]);
export type ChargeLifecycle = z.infer<typeof ChargeLifecycle>;

/** fee: a student's yearly fee item. opening_balance: a debt carried in (no student). */
export const ChargeKind = z.enum(["fee", "opening_balance"]);
export type ChargeKind = z.infer<typeof ChargeKind>;

/**
 * One amount the family owes: a yearly fee item of a student (one per
 * student, item and year) or an opening balance. `amountMinor` is the gross
 * amount; discounts live in ChargeAdjustment. No per-student installments:
 * timing is the family's PaymentSchedule (DEC-026).
 */
export const Charge = z.object({
  id: Id,
  familyAccountId: Id,
  /** null for an opening balance. */
  studentId: Id.nullable(),
  enrollmentId: Id.nullable(),
  academicYearId: Id,
  branchId: Id,
  /** null for an opening balance. */
  feeItemId: Id.nullable(),
  kind: ChargeKind,
  description: z.string().min(1),
  amountMinor: MinorAmount.positive(),
  currency: CurrencyCode,
  /** When the charge was raised; orders the automatic allocation. */
  chargedOn: IsoDate,
  lifecycle: ChargeLifecycle,
  cancelReason: z.string().nullable(),
  cancelledBy: Id.nullable(),
  cancelledAt: IsoDateTime.nullable(),
  ...auditFields,
});
export type Charge = z.infer<typeof Charge>;

export const AdjustmentKind = z.enum([
  "sibling",
  "staff_child",
  "scholarship",
  "manual",
  "late_fee",
  /** Automatic, under withdrawalPolicy = waive_unpaid. */
  "withdrawal_waiver",
  /** The unpaid part moved to another family's account (payer change). */
  "payer_transfer",
]);
export type AdjustmentKind = z.infer<typeof AdjustmentKind>;

/** Kinds a user may grant by hand (the others are written by operations). */
export const DiscountKind = z.enum([
  "sibling",
  "staff_child",
  "scholarship",
  "manual",
]);
export type DiscountKind = z.infer<typeof DiscountKind>;

export const AdjustmentInputMode = z.enum(["amount", "percent"]);
export type AdjustmentInputMode = z.infer<typeof AdjustmentInputMode>;

/** 0 < percent <= 100, at most two decimals (12.5 is fine). */
export const Percent = z
  .number()
  .positive("النسبة أكبر من صفر")
  .max(100, "النسبة لا تتجاوز 100")
  .refine(
    (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-9,
    "منزلتان عشريتان على الأكثر",
  );

/**
 * Discount (negative) or surcharge (positive) on a charge, in the charge's
 * currency. Net = charge.amountMinor + sum(adjustments). A percent discount
 * keeps the percent it was entered with; amountMinor is the rounded result.
 */
export const ChargeAdjustment = z.object({
  id: Id,
  chargeId: Id,
  kind: AdjustmentKind,
  amountMinor: MinorAmount.refine((n) => n !== 0, "المبلغ لا يكون صفراً"),
  inputMode: AdjustmentInputMode.default("amount"),
  percent: z.number().nullable().default(null),
  presetId: Id.nullable().default(null),
  reason: z.string().min(1),
  /** The discount this row gives back (DEC-044): cancelled by an opposite row, never edited. */
  reversesAdjustmentId: Id.nullable().default(null),
  createdBy: Id,
  createdAt: IsoDateTime,
  approvedBy: Id.nullable(),
});
export type ChargeAdjustment = z.infer<typeof ChargeAdjustment>;

/** A discount granted by hand (needs fees:update and a role in discountGrantRoles). */
export const AddDiscountInput = z
  .object({
    chargeId: Id,
    kind: DiscountKind,
    inputMode: AdjustmentInputMode,
    /** Positive; required when inputMode = amount. */
    amountMinor: MinorAmount.positive("المبلغ أكبر من صفر").nullable(),
    /** Required when inputMode = percent. */
    percent: Percent.nullable(),
    presetId: Id.nullable(),
    reason: z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)"),
  })
  .refine(
    (v) =>
      v.inputMode === "amount" ? v.amountMinor !== null : v.percent !== null,
    {
      path: ["amountMinor"],
      message: "أدخل قيمة الخصم",
    },
  );
export type AddDiscountInput = z.infer<typeof AddDiscountInput>;

/** Cancelling a discount granted by hand or from a preset (DEC-044). */
export const CancelDiscountInput = z.object({
  reason: z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)"),
});
export type CancelDiscountInput = z.infer<typeof CancelDiscountInput>;

export const CancelChargeInput = z.object({
  reason: z.string().trim().min(3),
});
export type CancelChargeInput = z.infer<typeof CancelChargeInput>;

/* ---------- price list (DEC-025) ---------- */

/** Suggested amount of a fee item for a grade in a branch and year. */
export const PriceListEntry = z.object({
  id: Id,
  academicYearId: Id,
  branchId: Id,
  gradeId: Id,
  feeItemId: Id,
  amountMinor: MinorAmount.positive(),
  /** The branch currency when the price was set. */
  currency: CurrencyCode,
  ...auditFields,
});
export type PriceListEntry = z.infer<typeof PriceListEntry>;

/** Replace the price list of one branch and year (null amount = no price). */
export const SavePriceListInput = z.object({
  academicYearId: Id,
  branchId: Id,
  entries: z.array(
    z.object({
      gradeId: Id,
      feeItemId: Id,
      amountMinor: MinorAmount.positive().nullable(),
    }),
  ),
});
export type SavePriceListInput = z.infer<typeof SavePriceListInput>;

export const CopyPriceListInput = z.object({
  fromYearId: Id,
  toYearId: Id,
  branchId: Id,
});
export type CopyPriceListInput = z.infer<typeof CopyPriceListInput>;

/* ---------- schedule (DEC-026) ---------- */

export const ScheduleLine = z.object({
  dueDate: IsoDate,
  amountMinor: MinorAmount.positive("مبلغ الدفعة أكبر من صفر"),
  label: z.string().trim().min(1),
});
export type ScheduleLine = z.infer<typeof ScheduleLine>;

/**
 * Optional, cumulative: overdue = max(0, expected up to today - paid up to
 * today). The lines never exceed the net fees; a shortfall is "unscheduled".
 * One per family, year and currency.
 */
export const PaymentSchedule = z.object({
  id: Id,
  familyAccountId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
  lines: z.array(ScheduleLine),
  ...auditFields,
});
export type PaymentSchedule = z.infer<typeof PaymentSchedule>;

export const SaveScheduleInput = z.object({
  familyAccountId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
  /** Empty = no schedule (the family only has a remaining balance). */
  lines: z.array(ScheduleLine),
});
export type SaveScheduleInput = z.infer<typeof SaveScheduleInput>;

export const ScheduleMode = z.enum(["single", "installments", "none"]);
export type ScheduleMode = z.infer<typeof ScheduleMode>;

/* ---------- discount presets ---------- */

export const DiscountPreset = z.object({
  id: Id,
  name: z.string().trim().min(2, "اكتب اسم الخصم"),
  kind: DiscountKind,
  type: AdjustmentInputMode,
  /** Percent (0..100] for "percent"; minor units for "amount". */
  value: z.number().positive(),
  /** Currency of an "amount" preset; null for a percent. */
  currency: CurrencyCode.nullable(),
  /** Suggested (never forced) from the Nth enrolled child of the family. */
  siblingOrderAtLeast: z.int().min(2).nullable(),
  ...auditFields,
  ...archiveFields,
});
export type DiscountPreset = z.infer<typeof DiscountPreset>;

const discountPresetFields = DiscountPreset.pick({
  name: true,
  kind: true,
  type: true,
  value: true,
  currency: true,
  siblingOrderAtLeast: true,
});
/**
 * Editing sends the changed fields only (DEC-046); the result is checked as a
 * whole `DiscountPresetInput`.
 */
export const DiscountPresetPatch = discountPresetFields.partial().strict();
export type DiscountPresetPatch = z.infer<typeof DiscountPresetPatch>;

export const DiscountPresetInput = discountPresetFields.refine(
  (v) => (v.type === "percent" ? v.value <= 100 : Number.isInteger(v.value)),
  {
    path: ["value"],
    message: "قيمة غير صالحة",
  },
);
export type DiscountPresetInput = z.infer<typeof DiscountPresetInput>;

/**
 * A sibling-discount suggestion the user chose to ignore for a child in a
 * year (DEC-027), so the family alert does not come back.
 */
export const DiscountSuggestionDismissal = z.object({
  id: Id,
  familyAccountId: Id,
  studentId: Id,
  presetId: Id,
  academicYearId: Id,
  ...auditFields,
});
export type DiscountSuggestionDismissal = z.infer<
  typeof DiscountSuggestionDismissal
>;

/** Apply or ignore one family discount alert. */
export const DiscountSuggestionInput = DiscountSuggestionDismissal.pick({
  familyAccountId: true,
  studentId: true,
  presetId: true,
  academicYearId: true,
});
export type DiscountSuggestionInput = z.infer<typeof DiscountSuggestionInput>;

/* ---------- student fees agreement ---------- */

/** Yearly fee items of one student (pre-filled from the price list, editable). */
export const StudentFeesInput = z.object({
  studentId: Id,
  enrollmentId: Id,
  items: z.array(
    z.object({
      feeItemId: Id,
      amountMinor: MinorAmount.positive("المبلغ أكبر من صفر"),
    }),
  ),
  /** Accepted suggestions or hand-picked discounts, applied to an item. */
  discounts: z.array(
    z.object({
      feeItemId: Id,
      kind: DiscountKind,
      inputMode: AdjustmentInputMode,
      amountMinor: MinorAmount.positive().nullable(),
      percent: Percent.nullable(),
      presetId: Id.nullable(),
      reason: z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)"),
    }),
  ),
  /**
   * default: a family with no schedule gets the policy's default;
   * redistribute: spread the new remaining over the schedule's coming lines;
   * keep: leave the schedule, the difference stays unscheduled.
   */
  schedule: z.enum(["default", "redistribute", "keep"]),
  /**
   * The family's whole schedule for the year and currency as the user set it
   * in the fees step (DEC-028); when given it replaces `schedule`. Lines
   * never add up to more than the year's net.
   */
  scheduleLines: z.array(ScheduleLine).nullable(),
});
export type StudentFeesInput = z.infer<typeof StudentFeesInput>;

/** Registration and fees saved together (DEC-028): all or nothing. */
export const RegistrationFeesInput = StudentFeesInput.omit({
  studentId: true,
  enrollmentId: true,
});
export type RegistrationFeesInput = z.infer<typeof RegistrationFeesInput>;

export const OpeningBalanceInput = z.object({
  familyAccountId: Id,
  branchId: Id,
  amountMinor: MinorAmount.positive("المبلغ أكبر من صفر"),
  description: z.string().trim().min(3, "اكتب وصفاً (3 أحرف على الأقل)"),
});
export type OpeningBalanceInput = z.infer<typeof OpeningBalanceInput>;

/** Explicit payer change for a student with fees: moves the unpaid part. */
export const ChangePayerInput = z.object({
  guardianId: Id,
  reason: z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)"),
});
export type ChangePayerInput = z.infer<typeof ChangePayerInput>;

export const ApplyPriceListInput = z.object({
  academicYearId: Id,
  studentIds: z.array(Id).min(1, "اختر طالباً واحداً على الأقل"),
});
export type ApplyPriceListInput = z.infer<typeof ApplyPriceListInput>;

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
  /** Withheld from a staff member's salary (staff children, or by policy). */
  "payroll_deduction",
  /**
   * A Bankak transfer paid in Sudanese pounds (DEC-032): a transfer method,
   * never in the drawer. The line's amount is its equivalent in the
   * payment's currency; the pounds and the rate live in `foreign`.
   */
  "bankak_sdg",
]);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

/**
 * What was really paid, when it was not in the payment's currency (Bankak,
 * DEC-032): the amount in that currency and the rate used, written down once
 * so the receipt never changes when today's rate does.
 */
export const ForeignAmount = z.object({
  currency: CurrencyCode,
  amountMinor: MinorAmount.positive(),
  /** Units of `currency` for 1 unit of the payment's currency (decimal text). */
  rate: DecimalString,
});
export type ForeignAmount = z.infer<typeof ForeignAmount>;

/**
 * What the receipt shows, copied when the payment is approved (DEC-023): a
 * reprint uses this copy, never today's names, grades or balances.
 */
export const ReceiptSnapshot = z.object({
  school: z.object({
    name: z.string(),
    logoAttachmentId: Id.nullable(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
    taxNumber: z.string().nullable(),
    commercialRegister: z.string().nullable(),
    footer: z.string().nullable(),
  }),
  branch: z.object({
    name: z.string(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  academicYearName: z.string().nullable(),
  payer: z.object({
    guardianId: Id,
    fullName: z.string(),
    /** E.164. */
    phone: z.string(),
    /** DEC-053; null on receipts printed before the numbers. */
    payerNumber: z.string().nullable().default(null),
  }),
  children: z.array(
    z.object({
      studentId: Id,
      fullName: z.string(),
      gradeName: z.string().nullable(),
      sectionName: z.string().nullable(),
    }),
  ),
  amountMinor: MinorAmount.positive(),
  lines: z.array(
    z.object({
      method: PaymentMethod,
      amountMinor: MinorAmount.positive(),
      reference: z.string().nullable(),
      /** Bankak: the pounds paid and the rate, frozen with the receipt. */
      foreign: ForeignAmount.nullable().default(null),
    }),
  ),
  /** The employee who took the money. */
  receivedByName: z.string(),
  /** The family's earlier receipts of the same year and currency, oldest first. */
  earlierPayments: z.array(
    z.object({
      number: z.string(),
      receivedOn: IsoDate,
      amountMinor: MinorAmount.positive(),
    }),
  ),
  /** The year's figures right after this payment. */
  totals: z.object({
    netMinor: z.int(),
    paidMinor: z.int(),
    remainingMinor: z.int(),
    overdueMinor: z.int(),
    /** Money left over for the payer (family_credit). */
    creditMinor: z.int(),
  }),
  /** The first payment date still open after this payment, if any. */
  nextDue: z
    .object({ dueDate: IsoDate, amountMinor: MinorAmount.positive() })
    .nullable(),
});
export type ReceiptSnapshot = z.infer<typeof ReceiptSnapshot>;

/** Receipt voucher (سند قبض). */
export const Payment = z.object({
  id: Id,
  /** Assigned on approval only; per-branch sequence, never reused. */
  number: z.string().nullable(),
  branchId: Id,
  /** One receipt per family payment, allocated automatically (DEC-024). */
  familyAccountId: Id,
  cashboxId: Id,
  status: PaymentStatus,
  currency: CurrencyCode,
  /** Copy of the rate from `currency` to the school reference currency. */
  exchangeRate: RateSnapshot.nullable(),
  receivedOn: IsoDate,
  notes: z.string().nullable(),
  idempotencyKey: Id,
  /**
   * Random, unguessable, given on approval; the receipt's QR opens
   * /r/:token. Never the receipt number.
   */
  verificationToken: z.string().nullable(),
  /** The receipt as printed, frozen on approval (DEC-023). */
  receipt: ReceiptSnapshot.nullable(),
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
  /** The bank transfer notice (image), when attached. */
  attachmentId: Id.nullable(),
  /** Bankak in pounds: `amountMinor` above is its equivalent (DEC-032). */
  foreign: ForeignAmount.nullable().default(null),
});
export type PaymentLine = z.infer<typeof PaymentLine>;

/**
 * Part of a payment applied to a charge, in the charge currency. Written by
 * the system only (the collector never chooses). Reversals are new negative
 * rows pointing at the original; nothing is edited or deleted.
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

/**
 * Money given back from an approved receipt (refundPolicy = manual only).
 * Append-only; a cash movement out goes with it.
 */
export const PaymentRefund = z.object({
  id: Id,
  paymentId: Id,
  amountMinor: MinorAmount.positive(),
  currency: CurrencyCode,
  /** How it went back: cash when the receipt had cash, else its method. */
  method: PaymentMethod,
  reason: z.string().min(1),
  refundedOn: IsoDate,
  createdBy: Id,
  createdAt: IsoDateTime,
});
export type PaymentRefund = z.infer<typeof PaymentRefund>;

export const CreatePaymentLineInput = z.object({
  method: PaymentMethod,
  currency: CurrencyCode,
  amountMinor: MinorAmount.positive("المبلغ أكبر من صفر"),
  reference: z.string().trim().max(60).nullable().default(null),
  attachmentId: Id.nullable().default(null),
  /** Bankak only: the pounds and the rate behind `amountMinor`. */
  foreign: ForeignAmount.nullable().default(null),
});

export const CreatePaymentInput = z
  .object({
    /** Generated by the client; a repeated key returns the same payment. */
    idempotencyKey: Id,
    familyAccountId: Id,
    cashboxId: Id,
    currency: CurrencyCode,
    receivedOn: IsoDate,
    notes: z.string().trim().max(200).nullable(),
    lines: z.array(CreatePaymentLineInput).min(1),
    /**
     * The amount the collector typed; with several lines (mixed) they must
     * add up to it exactly. null = the lines are the amount.
     */
    totalMinor: MinorAmount.positive().nullable().default(null),
    /** true = approve immediately (assigns number). */
    approve: z.boolean(),
  })
  .refine(
    (v) =>
      v.totalMinor === null ||
      v.lines.reduce((s, l) => s + l.amountMinor, 0) === v.totalMinor,
    {
      path: ["lines"],
      message: "مجموع طرق الدفع لا يساوي المبلغ",
    },
  );
/** What a caller sends (optional fields default to null). */
export type CreatePaymentInput = z.input<typeof CreatePaymentInput>;

export const CancelPaymentInput = z.object({
  reason: z.string().trim().min(3),
});
export type CancelPaymentInput = z.infer<typeof CancelPaymentInput>;

export const RefundPaymentInput = z.object({
  amountMinor: MinorAmount.positive("المبلغ أكبر من صفر"),
  reason: z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)"),
});
export type RefundPaymentInput = z.infer<typeof RefundPaymentInput>;
