/**
 * Student lifecycle after registration (§4.3, §5.3): transfer between
 * sections or branches, withdrawal, re-enrollment. Nothing is deleted or
 * rewritten: an enrollment is closed and a new one is opened.
 */
import { z } from "zod";
import { CurrencyCode, Id, IsoDate } from "./common";
import { ShareSummary } from "./views";

const reason = z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)");

export const TransferStudentInput = z.object({
  toSectionId: Id,
  /** First day in the new section; the old enrollment ends the day before. */
  date: IsoDate,
  reason,
});
export type TransferStudentInput = z.input<typeof TransferStudentInput>;

export const WithdrawalReason = z.enum([
  "relocation",
  "other_school",
  "financial",
  "academic",
  "health",
  "other",
]);
export type WithdrawalReason = z.infer<typeof WithdrawalReason>;

export const WithdrawStudentInput = z
  .object({
    /** Last day the student is enrolled. */
    date: IsoDate,
    reasonCode: WithdrawalReason,
    /** Free text; required when the reason is "other". */
    reasonText: z.string().trim().default(""),
  })
  .refine((v) => v.reasonCode !== "other" || v.reasonText.length >= 3, {
    path: ["reasonText"],
    message: "اكتب سبب الانسحاب",
  });
export type WithdrawStudentInput = z.input<typeof WithdrawStudentInput>;

export const ReenrollStudentInput = z.object({
  sectionId: Id,
  startDate: IsoDate,
  reason: z.string().trim().default(""),
});
export type ReenrollStudentInput = z.input<typeof ReenrollStudentInput>;

/**
 * One yearly charge of the closing enrollment: its net, the part of the
 * family's payments allocated to it (automatic, for information) and what
 * is left.
 */
export const SettlementCharge = z.object({
  chargeId: Id,
  description: z.string(),
  currency: CurrencyCode,
  netMinor: z.int(),
  paidMinor: z.int(),
  remainingMinor: z.int(),
});
export type SettlementCharge = z.infer<typeof SettlementCharge>;

/**
 * What closing an enrollment does to the money (no per-student installments
 * any more). A transfer keeps the old charges; a withdrawal follows the
 * school's withdrawalPolicy (DEC-027):
 * - keep_full: the remaining stays family debt;
 * - waive_unpaid: an automatic "إعفاء عند الانسحاب" discount for the unpaid
 *   remainder (needs fees:cancel, otherwise the accountant applies it).
 */
export const SettlementPreview = z.object({
  enrollmentId: Id,
  familyAccountId: Id.nullable(),
  /** Last day of the closing enrollment. */
  endDate: IsoDate,
  charges: z.array(SettlementCharge),
  /** The child's share per currency (never summed across currencies). */
  shares: z.array(ShareSummary),
  withdrawalPolicy: z.enum(["keep_full", "waive_unpaid"]),
  refundPolicy: z.enum(["none", "manual", "family_credit"]),
  /** Waived on withdrawal under waive_unpaid, per currency. */
  waiver: z.array(z.object({ currency: CurrencyCode, amountMinor: z.int() })),
  /** The caller may apply the waiver here (`fees:cancel` in the branch). */
  canWaive: z.boolean(),
  /** Paid money of the family not allocated to any charge, per currency. */
  familyExcess: z.array(
    z.object({ currency: CurrencyCode, amountMinor: z.int() }),
  ),
  /** Currency of the destination branch when it differs from the old one. */
  targetCurrency: CurrencyCode.nullable(),
  sourceCurrency: CurrencyCode,
});
export type SettlementPreview = z.infer<typeof SettlementPreview>;
