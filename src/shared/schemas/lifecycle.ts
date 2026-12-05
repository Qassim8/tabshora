/**
 * Student lifecycle after registration (§4.3, §5.3): transfer between
 * sections or branches, withdrawal, re-enrollment. Nothing is deleted or
 * rewritten: an enrollment is closed and a new one is opened.
 */
import { z } from "zod";
import { CurrencyCode, Id, IsoDate } from "./common";
import { AccountSummary, ChargeStatus } from "./views";

const reason = z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)");

export const TransferStudentInput = z.object({
  toSectionId: Id,
  /** First day in the new section; the old enrollment ends the day before. */
  date: IsoDate,
  reason,
  /** Future unpaid charges of the old enrollment to cancel (needs `fees:cancel`). */
  cancelChargeIds: z.array(Id).default([]),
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
    cancelChargeIds: z.array(Id).default([]),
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
 * Where a charge of the closing enrollment ends up:
 * - settled: due on or before the end date and nothing left;
 * - debt: due on or before the end date with something left (stays, shows in arrears);
 * - future: due after the end date, nothing paid (may be cancelled);
 * - prepaid: due after the end date with something paid (stays; no refund in v1, DEC-010).
 */
export const SettlementKind = z.enum(["settled", "debt", "future", "prepaid"]);
export type SettlementKind = z.infer<typeof SettlementKind>;

export const SettlementCharge = z.object({
  chargeId: Id,
  description: z.string(),
  dueDate: IsoDate,
  currency: CurrencyCode,
  netMinor: z.int(),
  paidMinor: z.int(),
  remainingMinor: z.int(),
  status: ChargeStatus,
  kind: SettlementKind,
  /** Why it cannot be cancelled (paid on it, a draft receipt…); null = it can. */
  blockedReason: z.string().nullable(),
});
export type SettlementCharge = z.infer<typeof SettlementCharge>;

export const SettlementPreview = z.object({
  enrollmentId: Id,
  /** Last day of the closing enrollment. */
  endDate: IsoDate,
  /** Active charges of the closing enrollment, by due date. */
  charges: z.array(SettlementCharge),
  /** Per currency, as of the end date (never summed across currencies). */
  summary: z.array(AccountSummary),
  /** The caller may cancel charges here (`fees:cancel` in the branch). */
  canCancel: z.boolean(),
  /** Currency of the destination branch when it differs from the old one. */
  targetCurrency: CurrencyCode.nullable(),
  sourceCurrency: CurrencyCode,
});
export type SettlementPreview = z.infer<typeof SettlementPreview>;

/** The default choice: every future charge that can be cancelled. */
export const defaultCancellations = (preview: SettlementPreview): Id[] =>
  preview.canCancel
    ? preview.charges
        .filter((c) => c.kind === "future" && c.blockedReason === null)
        .map((c) => c.chargeId)
    : [];
