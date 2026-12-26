/**
 * The family account (DEC-024..027) in the mock "database": charges per
 * student, balance per family, automatic allocation and re-allocation.
 * Allocation rows are never edited or deleted: a move is a reversal row plus
 * a new row, with one audit entry. Callers run these in `k.transaction`.
 */
import {
  AddDiscountInput,
  CancelChargeInput,
  CancelDiscountInput,
  ChangePayerInput,
  OpeningBalanceInput,
  SaveScheduleInput,
  StudentFeesInput,
  type AccountSummary,
  type Charge,
  type ChargeAdjustment,
  type CurrencyCode,
  type DiscountSuggestionDismissal,
  type DiscountSuggestionInput,
  type Enrollment,
  type FamilyAccount,
  type Id,
  type IsoDate,
  type PaymentAllocation,
  type PaymentSchedule,
  type ScheduleLine,
} from "@/shared/schemas";
import { conflict, forbidden, notFound, validation } from "@/shared/errors";
import {
  balanceOfCharge,
  comingDates,
  belowFrozenMessage,
  DISCOUNT_CANCELLED_MESSAGE,
  feeParts,
  FROZEN_CHARGE_MESSAGE,
  isGrantedDiscount,
  NOT_A_DISCOUNT_MESSAGE,
  nothingLeftOnPayerMessage,
  familyAccountSummary,
  familyNetPaid as familyNetPaidOf,
  netOfCharge,
  percentOf,
  planFamilySettlement,
  rescheduleRemaining,
  suggestSchedule,
  transferredOf,
  unallocatedCredit,
  validateAdjustment,
  validateChargeCancellation,
  yearNetPaid as yearNetPaidOf,
  type AllocationKey,
  type AllocationLike,
  type OpenCharge,
} from "@/shared/finance";
import { formatMoney, money } from "@/shared/money";
import { formatPayerNumber } from "@/shared/payerNumber";
import { WITHDRAWAL_WAIVER_REASON } from "@/shared/lifecycle";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { branchCurrency, effectiveAllocations } from "./queries";

export const REALLOCATION_REASON = "إعادة حساب المدفوع بعد خصم أو إلغاء";
export const CREDIT_REASON = "استخدام رصيد ولي الأمر على رسوم جديدة";

/* ---------- lookups ---------- */

export const payerGuardianId = (db: MockDb, studentId: Id): Id | null =>
  db.studentGuardians.find((l) => l.studentId === studentId && l.isPayer)
    ?.guardianId ?? null;

export const familyByGuardian = (db: MockDb, guardianId: Id) =>
  db.familyAccounts.find((f) => f.guardianId === guardianId);

export const familyOfStudent = (db: MockDb, studentId: Id) => {
  const gid = payerGuardianId(db, studentId);
  return gid ? familyByGuardian(db, gid) : undefined;
};

/** Students whose payer is the family's guardian (any status). */
export const childrenOfFamily = (db: MockDb, family: FamilyAccount) =>
  db.studentGuardians
    .filter((l) => l.guardianId === family.guardianId && l.isPayer)
    .map((l) => l.studentId);

/** Created, with its number, with the first student whose payer is that guardian. */
export function ensureFamilyAccount(
  ctx: OpContext,
  guardianId: Id,
): FamilyAccount {
  const existing = familyByGuardian(ctx.db, guardianId);
  if (existing) return existing;
  ctx.db.payerSequence += 1;
  const row: FamilyAccount = {
    id: ctx.newId(),
    guardianId,
    payerNumber: formatPayerNumber(ctx.db.payerSequence),
    notes: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  ctx.db.familyAccounts.push(row);
  return row;
}

export function familyOrThrow(db: MockDb, id: Id): FamilyAccount {
  const f = db.familyAccounts.find((x) => x.id === id);
  if (!f) throw notFound("ولي الأمر وأبناؤه");
  return f;
}

export function chargeOrThrow(db: MockDb, id: Id): Charge {
  const c = db.charges.find((x) => x.id === id);
  if (!c) throw notFound("نوع الرسوم");
  return c;
}

/** Whole amount of a payment in its own currency. */
export const paymentAmountMinor = (db: MockDb, paymentId: Id) =>
  db.paymentLines
    .filter((l) => l.paymentId === paymentId)
    .reduce((s, l) => s + (l.convertedAmountMinor ?? l.amountMinor), 0);

/** Given back from a receipt so far (refundPolicy = manual). */
export const paymentRefundedMinor = (db: MockDb, paymentId: Id) =>
  db.paymentRefunds
    .filter((r) => r.paymentId === paymentId)
    .reduce((s, r) => s + r.amountMinor, 0);

/** What the school still holds of a receipt: its amount less refunds. */
export const paymentHeldMinor = (db: MockDb, paymentId: Id) =>
  paymentAmountMinor(db, paymentId) - paymentRefundedMinor(db, paymentId);

/** Effective allocations with their payment's date (for "paid up to"). */
export function datedAllocations(db: MockDb): AllocationLike[] {
  const dateOf = new Map(db.payments.map((p) => [p.id, p.receivedOn]));
  return effectiveAllocations(db).map((a) => ({
    chargeId: a.chargeId,
    amountMinor: a.amountMinor,
    receivedOn: dateOf.get(a.paymentId),
  }));
}

export function ledgerOf(db: MockDb, familyId: Id) {
  const charges = db.charges.filter((c) => c.familyAccountId === familyId);
  const ids = new Set(charges.map((c) => c.id));
  const adjustments = db.chargeAdjustments.filter((a) => ids.has(a.chargeId));
  const allocations = datedAllocations(db).filter((a) => ids.has(a.chargeId));
  return { charges, adjustments, allocations };
}

/** Unallocated money of the family's approved payments, per currency. */
export function creditOf(db: MockDb, familyId: Id): Map<CurrencyCode, number> {
  return unallocatedCredit(
    db.payments
      .filter((p) => p.familyAccountId === familyId && p.status === "approved")
      .map((p) => ({ id: p.id, currency: p.currency, heldMinor: paymentHeldMinor(db, p.id) })),
    effectiveAllocations(db),
  );
}

export function familySummaries(
  db: MockDb,
  familyId: Id,
  asOf: IsoDate,
  academicYearId?: Id,
): AccountSummary[] {
  const l = ledgerOf(db, familyId);
  return familyAccountSummary(
    {
      ...l,
      schedules: db.paymentSchedules.filter(
        (s) => s.familyAccountId === familyId,
      ),
      credit: creditOf(db, familyId),
    },
    asOf,
    academicYearId,
  );
}

export const allocationKeyOf = (db: MockDb, c: Charge): AllocationKey => ({
  chargeId: c.id,
  kind: c.kind,
  chargedOn: c.chargedOn,
  studentNumber: c.studentId
    ? (db.students.find((s) => s.id === c.studentId)?.studentNumber ?? null)
    : null,
  feeKind: c.feeItemId
    ? (db.feeItems.find((f) => f.id === c.feeItemId)?.kind ?? null)
    : null,
});

/** Active charges of the family in one currency with what is left on each. */
export function openChargesOf(
  db: MockDb,
  familyId: Id,
  currency: CurrencyCode,
): OpenCharge[] {
  const { charges, adjustments, allocations } = ledgerOf(db, familyId);
  return charges
    .filter((c) => c.currency === currency && c.lifecycle === "active")
    .map((c) => ({
      ...allocationKeyOf(db, c),
      currency,
      balanceMinor: balanceOfCharge(c, adjustments, allocations),
    }));
}

/** Net and paid of the family in one currency (all years). */
export function familyNetPaid(
  db: MockDb,
  familyId: Id,
  currency: CurrencyCode,
) {
  return familyNetPaidOf(ledgerOf(db, familyId), currency);
}

const policy = (db: MockDb) => db.school.financePolicy;

/* ---------- re-allocation and credit ---------- */

/**
 * Move what a charge holds above its net to the siblings' open charges and,
 * under family_credit, place unallocated money on open charges. Writes
 * reversal rows and new rows (never edits) and one audit entry. Throws when
 * freed money finds no place and the policy forbids an excess.
 */
export function settleFamily(
  ctx: OpContext,
  familyId: Id,
  currency: CurrencyCode,
): void {
  const { db } = ctx;
  const { adjustments } = ledgerOf(db, familyId);
  const charges = db.charges.filter(
    (c) => c.familyAccountId === familyId && c.currency === currency,
  );
  const chargeIds = new Set(charges.map((c) => c.id));
  const approved = db.payments.filter(
    (p) =>
      p.familyAccountId === familyId &&
      p.status === "approved" &&
      p.currency === currency,
  );
  const approvedIds = new Set(approved.map((p) => p.id));
  const rows = db.paymentAllocations.filter(
    (a) => approvedIds.has(a.paymentId) && chargeIds.has(a.chargeId),
  );
  const plan = planFamilySettlement({
    charges: charges.map((c) => ({
      ...allocationKeyOf(db, c),
      netMinor: netOfCharge(c, adjustments),
    })),
    allocations: rows,
    payments: approved.map((p) => ({
      id: p.id,
      receivedOn: p.receivedOn,
      amountMinor: paymentHeldMinor(db, p.id),
    })),
    refundPolicy: policy(db).refundPolicy,
  });
  if (plan.reversals.length === 0 && plan.allocations.length === 0) return;

  const written: PaymentAllocation[] = [];
  for (const r of plan.reversals) {
    const row: PaymentAllocation = {
      id: ctx.newId(),
      paymentId: r.paymentId,
      chargeId: r.chargeId,
      amountMinor: -r.amountMinor,
      reversesAllocationId: r.allocationId,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
    };
    db.paymentAllocations.push(row);
    written.push(row);
  }
  for (const a of plan.allocations) {
    const row: PaymentAllocation = {
      id: ctx.newId(),
      paymentId: a.paymentId,
      chargeId: a.chargeId,
      amountMinor: a.amountMinor,
      reversesAllocationId: null,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
    };
    db.paymentAllocations.push(row);
    written.push(row);
  }
  const moved = plan.reversals.length > 0;
  writeAudit(ctx, {
    action: moved ? "finance.reallocate" : "finance.credit_applied",
    entityType: "family_account",
    entityId: familyId,
    branchId: null,
    after: {
      currency,
      reversals: plan.reversals,
      allocations: plan.allocations,
      excessMinor: plan.excessMinor,
      rowIds: written.map((w) => w.id),
    },
    reason: moved ? REALLOCATION_REASON : CREDIT_REASON,
  });
}

/* ---------- discounts ---------- */

/** Role keys of the actor (any scope). */
export const actorRoleKeys = (db: MockDb, actorId: Id) => {
  const roleIds = new Set(
    db.userRoles.filter((u) => u.userId === actorId).map((u) => u.roleId),
  );
  return db.roles.filter((r) => roleIds.has(r.id)).map((r) => r.key);
};

/** DEC-027: only roles listed in discountGrantRoles may grant a discount. */
export const mayGrantDiscount = (db: MockDb, actorId: Id) => {
  const allowed = new Set(policy(db).discountGrantRoles);
  return actorRoleKeys(db, actorId).some((k) => allowed.has(k));
};

export function assertMayGrantDiscount(db: MockDb, actorId: Id): void {
  if (!mayGrantDiscount(db, actorId))
    throw forbidden("منح الخصومات مقصور على الأدوار المحددة في سياسات المالية");
}

/**
 * A charge on a family that is not the student's current payer (DEC-044): what
 * was paid before the change stays as it was, so nothing changes on it by hand.
 */
function assertNotFrozen(db: MockDb, charge: Charge): void {
  if (
    charge.studentId !== null &&
    familyOfStudent(db, charge.studentId)?.id !== charge.familyAccountId
  )
    throw conflict(FROZEN_CHARGE_MESSAGE);
}

type DiscountSpec = Pick<
  AddDiscountInput,
  "kind" | "inputMode" | "amountMinor" | "percent" | "presetId" | "reason"
>;

/** The (negative) amount a discount gives on a charge; percent half-up. */
export function discountAmount(charge: Charge, spec: DiscountSpec): number {
  const raw =
    spec.inputMode === "percent"
      ? percentOf(charge.amountMinor, spec.percent ?? 0)
      : (spec.amountMinor ?? 0);
  if (raw <= 0) throw validation("قيمة الخصم أكبر من صفر");
  return -raw;
}

function pushDiscount(
  ctx: OpContext,
  charge: Charge,
  spec: DiscountSpec,
): ChargeAdjustment {
  const { db } = ctx;
  if (charge.lifecycle === "cancelled")
    throw conflict("لا يُخصم على رسوم ملغاة");
  assertNotFrozen(db, charge);
  if (spec.presetId && !db.discountPresets.some((p) => p.id === spec.presetId))
    throw notFound("الخصم الجاهز");
  const amountMinor = discountAmount(charge, spec);
  const { adjustments } = ledgerOf(db, charge.familyAccountId);
  const family = familyNetPaid(db, charge.familyAccountId, charge.currency);
  try {
    validateAdjustment({
      chargeNetMinor: netOfCharge(charge, adjustments),
      familyNetMinor: family.netMinor,
      familyPaidMinor: family.paidMinor,
      amountMinor,
      refundPolicy: policy(db).refundPolicy,
    });
  } catch (e) {
    throw validation(e instanceof Error ? e.message : "خصم غير صالح");
  }
  const row: ChargeAdjustment = {
    id: ctx.newId(),
    chargeId: charge.id,
    kind: spec.kind,
    amountMinor,
    inputMode: spec.inputMode,
    percent: spec.inputMode === "percent" ? spec.percent : null,
    presetId: spec.presetId,
    reason: spec.reason,
    reversesAdjustmentId: null,
    createdBy: ctx.actorId,
    createdAt: ctx.now,
    approvedBy: ctx.actorId,
  };
  db.chargeAdjustments.push(row);
  return row;
}

/** A discount on one charge; what was paid on it moves to the siblings. */
export function addDiscount(
  ctx: OpContext,
  raw: AddDiscountInput,
): ChargeAdjustment {
  const parsed = AddDiscountInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات الخصم غير صالحة", parsed.error.issues);
  assertMayGrantDiscount(ctx.db, ctx.actorId);
  const charge = chargeOrThrow(ctx.db, parsed.data.chargeId);
  const row = pushDiscount(ctx, charge, parsed.data);
  settleFamily(ctx, charge.familyAccountId, charge.currency);
  writeAudit(ctx, {
    action: "charge.adjust",
    entityType: "charge",
    entityId: charge.id,
    branchId: charge.branchId,
    after: row,
    reason: row.reason,
  });
  return row;
}

export function adjustmentOrThrow(db: MockDb, id: Id): ChargeAdjustment {
  const a = db.chargeAdjustments.find((x) => x.id === id);
  if (!a) throw notFound("الخصم");
  return a;
}

/**
 * Cancelling a discount (DEC-044): one opposite row on the same charge, once.
 * A sibling preset is also remembered as ignored, so its suggestion does not
 * come back by itself; adding it again is a choice.
 */
export function cancelDiscount(
  ctx: OpContext,
  adjustmentId: Id,
  raw: CancelDiscountInput,
): ChargeAdjustment {
  const parsed = CancelDiscountInput.safeParse(raw);
  if (!parsed.success) throw validation("سبب إلغاء الخصم مطلوب");
  const { db } = ctx;
  assertMayGrantDiscount(db, ctx.actorId);
  const discount = adjustmentOrThrow(db, adjustmentId);
  const charge = chargeOrThrow(db, discount.chargeId);
  if (!isGrantedDiscount(discount)) throw conflict(NOT_A_DISCOUNT_MESSAGE);
  if (db.chargeAdjustments.some((a) => a.reversesAdjustmentId === discount.id))
    throw conflict(DISCOUNT_CANCELLED_MESSAGE);
  if (charge.lifecycle === "cancelled")
    throw conflict("لا يُلغى خصم على رسوم ملغاة");
  assertNotFrozen(db, charge);
  const row: ChargeAdjustment = {
    id: ctx.newId(),
    chargeId: charge.id,
    kind: discount.kind,
    amountMinor: -discount.amountMinor,
    inputMode: "amount",
    percent: null,
    presetId: null,
    reason: parsed.data.reason,
    reversesAdjustmentId: discount.id,
    createdBy: ctx.actorId,
    createdAt: ctx.now,
    approvedBy: ctx.actorId,
  };
  db.chargeAdjustments.push(row);
  const preset = db.discountPresets.find((p) => p.id === discount.presetId);
  if (preset && preset.siblingOrderAtLeast !== null && charge.studentId && charge.academicYearId)
    rememberDismissal(ctx, {
      familyAccountId: charge.familyAccountId,
      studentId: charge.studentId,
      presetId: preset.id,
      academicYearId: charge.academicYearId,
    });
  // Under family_credit, unallocated money covers what reopened.
  settleFamily(ctx, charge.familyAccountId, charge.currency);
  writeAudit(ctx, {
    action: "charge.adjust_cancel",
    entityType: "charge",
    entityId: charge.id,
    branchId: charge.branchId,
    before: discount,
    after: row,
    reason: row.reason,
  });
  return row;
}

/** One ignored suggestion per student, preset and year, for the payer of now. */
export function rememberDismissal(
  ctx: OpContext,
  input: DiscountSuggestionInput,
): DiscountSuggestionDismissal {
  const rows = ctx.db.discountSuggestionDismissals;
  const existing = rows.find(
    (d) =>
      d.studentId === input.studentId &&
      d.presetId === input.presetId &&
      d.academicYearId === input.academicYearId,
  );
  if (existing) {
    existing.familyAccountId = input.familyAccountId;
    existing.updatedAt = ctx.now;
    return existing;
  }
  const row: DiscountSuggestionDismissal = {
    id: ctx.newId(),
    ...input,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  rows.push(row);
  return row;
}

/** Cancelling (never deleting); paid money on it moves to the siblings. */
export function cancelCharge(
  ctx: OpContext,
  chargeId: Id,
  raw: { reason: string },
): Charge {
  const parsed = CancelChargeInput.safeParse(raw);
  if (!parsed.success) throw validation("سبب الإلغاء مطلوب");
  const { db } = ctx;
  const charge = chargeOrThrow(db, chargeId);
  assertNotFrozen(db, charge);
  const { adjustments } = ledgerOf(db, charge.familyAccountId);
  const family = familyNetPaid(db, charge.familyAccountId, charge.currency);
  try {
    validateChargeCancellation({
      chargeNetMinor: netOfCharge(charge, adjustments),
      familyNetMinor: family.netMinor,
      familyPaidMinor: family.paidMinor,
      refundPolicy: policy(db).refundPolicy,
      alreadyCancelled: charge.lifecycle === "cancelled",
    });
  } catch (e) {
    throw conflict(e instanceof Error ? e.message : "لا يمكن إلغاء هذه الرسوم");
  }
  const before = { ...charge };
  charge.lifecycle = "cancelled";
  charge.cancelReason = parsed.data.reason;
  charge.cancelledBy = ctx.actorId;
  charge.cancelledAt = ctx.now;
  charge.updatedAt = ctx.now;
  settleFamily(ctx, charge.familyAccountId, charge.currency);
  writeAudit(ctx, {
    action: "charge.cancel",
    entityType: "charge",
    entityId: charge.id,
    branchId: charge.branchId,
    before,
    after: charge,
    reason: parsed.data.reason,
  });
  return charge;
}

/* ---------- schedule ---------- */

export const scheduleOf = (
  db: MockDb,
  familyId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
) =>
  db.paymentSchedules.find(
    (s) =>
      s.familyAccountId === familyId &&
      s.academicYearId === academicYearId &&
      s.currency === currency,
  );

/** Net and paid of one year's charges of the family in one currency. */
export function yearNetPaid(
  db: MockDb,
  familyId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
  asOf?: IsoDate,
) {
  return yearNetPaidOf(
    ledgerOf(db, familyId),
    academicYearId,
    currency,
    asOf,
  );
}

function writeSchedule(
  ctx: OpContext,
  familyId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
  lines: ScheduleLine[],
): PaymentSchedule {
  const { db } = ctx;
  const sorted = [...lines].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const existing = scheduleOf(db, familyId, academicYearId, currency);
  const before = existing ? structuredClone(existing) : null;
  let row: PaymentSchedule;
  if (existing) {
    existing.lines = sorted;
    existing.updatedAt = ctx.now;
    row = existing;
  } else {
    row = {
      id: ctx.newId(),
      familyAccountId: familyId,
      academicYearId,
      currency,
      lines: sorted,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    db.paymentSchedules.push(row);
  }
  writeAudit(ctx, {
    action: "family.schedule",
    entityType: "family_account",
    entityId: familyId,
    branchId: null,
    before,
    after: row,
  });
  return row;
}

/** Lines never add up to more than the year's net; empty = no schedule. */
export function saveSchedule(
  ctx: OpContext,
  raw: SaveScheduleInput,
): PaymentSchedule {
  const parsed = SaveScheduleInput.safeParse(raw);
  if (!parsed.success)
    throw validation("راجع مواعيد الدفع", parsed.error.issues);
  const input = parsed.data;
  familyOrThrow(ctx.db, input.familyAccountId);
  const { netMinor } = yearNetPaid(
    ctx.db,
    input.familyAccountId,
    input.academicYearId,
    input.currency,
  );
  const sum = input.lines.reduce((s, l) => s + l.amountMinor, 0);
  if (sum > netMinor)
    throw validation(
      "مجموع مواعيد الدفع أكبر من المطلوب لهذا العام؛ خفّض مبلغ إحدى الدفعات",
    );
  return writeSchedule(
    ctx,
    input.familyAccountId,
    input.academicYearId,
    input.currency,
    input.lines,
  );
}

/** First due date of a new schedule: the year's start, or today once begun. */
export const scheduleStartOf = (
  db: MockDb,
  academicYearId: Id,
  today: IsoDate,
) => {
  const year = db.academicYears.find((y) => y.id === academicYearId);
  return year && year.startDate > today ? year.startDate : today;
};

/** The policy's default schedule over the year's net (from today). */
export function applyDefaultSchedule(
  ctx: OpContext,
  familyId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
): void {
  const { db } = ctx;
  const { netMinor } = yearNetPaid(db, familyId, academicYearId, currency);
  const d = policy(db).defaultSchedule;
  const lines = suggestSchedule(
    netMinor,
    d.mode,
    d.count,
    d.intervalMonths,
    scheduleStartOf(db, academicYearId, ctx.today),
  );
  if (lines.length > 0)
    writeSchedule(ctx, familyId, academicYearId, currency, lines);
}

/** Spread the new remaining over the schedule's coming lines. */
export function redistributeSchedule(
  ctx: OpContext,
  familyId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
): void {
  const { db } = ctx;
  const schedule = scheduleOf(db, familyId, academicYearId, currency);
  if (!schedule || schedule.lines.length === 0) {
    applyDefaultSchedule(ctx, familyId, academicYearId, currency);
    return;
  }
  const { netMinor, paidMinor } = yearNetPaid(
    db,
    familyId,
    academicYearId,
    currency,
    ctx.today,
  );
  const dates = comingDates(schedule.lines, netMinor, paidMinor, ctx.today);
  writeSchedule(
    ctx,
    familyId,
    academicYearId,
    currency,
    rescheduleRemaining(schedule.lines, netMinor, paidMinor, dates),
  );
}

/* ---------- student fees agreement ---------- */

const feePartsOf = (
  db: MockDb,
  studentId: Id,
  feeItemId: Id,
  academicYearId: Id,
  currency: CurrencyCode,
) =>
  feeParts(
    db.charges.filter(
      (c) =>
        c.studentId === studentId &&
        c.feeItemId === feeItemId &&
        c.academicYearId === academicYearId &&
        c.currency === currency &&
        c.kind === "fee" &&
        c.lifecycle === "active",
    ),
    familyOfStudent(db, studentId)?.id ?? null,
    db.chargeAdjustments,
  );

export type FeesResult = { familyAccountId: Id; chargeIds: Id[] };

/**
 * One yearly charge per student, fee item and year: new items are added,
 * changed amounts are updated (audited); discounts and the schedule follow.
 * Items left out are untouched (removing one is a cancellation). An amount is
 * the student's whole yearly fee: after a payer change, what was billed before
 * it is frozen and only the difference is on the current payer (DEC-044).
 */
export function setStudentFees(
  ctx: OpContext,
  raw: StudentFeesInput,
  options: { audit?: boolean } = {},
): FeesResult {
  const parsed = StudentFeesInput.safeParse(raw);
  if (!parsed.success)
    throw validation("راجع الرسوم المدخلة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  const enrollment = db.enrollments.find((e) => e.id === input.enrollmentId);
  if (!enrollment || enrollment.studentId !== input.studentId)
    throw notFound("تسجيل الطالب");
  const year = db.academicYears.find((y) => y.id === enrollment.academicYearId);
  if (!year || year.archivedAt !== null)
    throw conflict("العام الدراسي مؤرشف: لا تُضاف فيه رسوم");
  const payer = payerGuardianId(db, input.studentId);
  if (!payer) throw validation("حدّد ولي الأمر الدافع أولاً");
  const family = ensureFamilyAccount(ctx, payer);
  const currency = branchCurrency(db, enrollment.branchId);
  if (new Set(input.items.map((i) => i.feeItemId)).size !== input.items.length)
    throw validation("لا يتكرر نوع الرسوم للطالب في العام نفسه");

  const touched: Id[] = [];
  const changes: { chargeId: Id; before: number | null; after: number }[] = [];
  for (const item of input.items) {
    const fee = db.feeItems.find((f) => f.id === item.feeItemId);
    if (!fee) throw notFound("نوع الرسوم");
    const { own, previous, ownMinor, frozenMinor } = feePartsOf(
      db,
      input.studentId,
      fee.id,
      enrollment.academicYearId,
      currency,
    );
    const nextMinor = item.amountMinor - frozenMinor;
    if (nextMinor < 0)
      throw validation(belowFrozenMessage(fee.name, formatMoney(money(frozenMinor, currency))));
    if (own) {
      touched.push(own.id);
      if (nextMinor === ownMinor) continue;
      if (nextMinor === 0) throw validation(nothingLeftOnPayerMessage(fee.name));
      // What a payer change moved away from this charge stays moved.
      const amountMinor = nextMinor - transferredOf(own.id, db.chargeAdjustments);
      const adj = db.chargeAdjustments
        .filter((a) => a.chargeId === own.id)
        .reduce((s, a) => s + a.amountMinor, 0);
      if (amountMinor + adj < 0)
        throw validation(`مبلغ «${fee.name}» أقل من الخصومات المسجلة عليه`);
      changes.push({ chargeId: own.id, before: own.amountMinor, after: amountMinor });
      own.amountMinor = amountMinor;
      own.updatedAt = ctx.now;
      continue;
    }
    // All of it was billed before the payer changed: nothing on this one.
    if (nextMinor === 0) continue;
    if (fee.archivedAt && !previous)
      throw conflict(`نوع الرسوم «${fee.name}» مؤرشف؛ اختر نوعاً آخر`);
    const charge: Charge = {
      id: ctx.newId(),
      familyAccountId: family.id,
      studentId: input.studentId,
      enrollmentId: enrollment.id,
      academicYearId: enrollment.academicYearId,
      branchId: enrollment.branchId,
      feeItemId: fee.id,
      kind: "fee",
      description: fee.name,
      amountMinor: nextMinor,
      currency,
      chargedOn: ctx.today,
      lifecycle: "active",
      cancelReason: null,
      cancelledBy: null,
      cancelledAt: null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    db.charges.push(charge);
    touched.push(charge.id);
    changes.push({
      chargeId: charge.id,
      before: null,
      after: nextMinor,
    });
  }

  if (input.discounts.length > 0) assertMayGrantDiscount(db, ctx.actorId);
  const discounts: ChargeAdjustment[] = [];
  for (const d of input.discounts) {
    const { own: charge } = feePartsOf(
      db,
      input.studentId,
      d.feeItemId,
      enrollment.academicYearId,
      currency,
    );
    if (!charge) throw validation("الخصم على رسوم غير موجودة للطالب");
    discounts.push(pushDiscount(ctx, charge, d));
  }

  settleFamily(ctx, family.id, currency);
  const hasSchedule =
    (scheduleOf(db, family.id, enrollment.academicYearId, currency)?.lines
      .length ?? 0) > 0;
  if (input.scheduleLines !== null)
    saveSchedule(ctx, {
      familyAccountId: family.id,
      academicYearId: enrollment.academicYearId,
      currency,
      lines: input.scheduleLines,
    });
  else if (input.schedule === "redistribute" && hasSchedule)
    redistributeSchedule(ctx, family.id, enrollment.academicYearId, currency);
  else if (input.schedule !== "keep" && !hasSchedule)
    applyDefaultSchedule(ctx, family.id, enrollment.academicYearId, currency);

  if (options.audit !== false && (changes.length > 0 || discounts.length > 0))
    writeAudit(ctx, {
      action: "student.fees",
      entityType: "student",
      entityId: input.studentId,
      branchId: enrollment.branchId,
      after: {
        familyAccountId: family.id,
        currency,
        charges: changes,
        discounts: discounts.map((d) => ({
          chargeId: d.chargeId,
          amountMinor: d.amountMinor,
          kind: d.kind,
          percent: d.percent,
        })),
        schedule: input.schedule,
      },
    });
  return { familyAccountId: family.id, chargeIds: touched };
}

/* ---------- opening balance ---------- */

export function addOpeningBalance(
  ctx: OpContext,
  raw: OpeningBalanceInput,
  academicYearId: Id,
): Charge {
  const parsed = OpeningBalanceInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات الرصيد الافتتاحي غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  if (!policy(db).allowOpeningBalance)
    throw forbidden("السياسة الحالية لا تسمح بإدخال رصيد افتتاحي");
  const family = familyOrThrow(db, input.familyAccountId);
  const branch = db.branches.find((b) => b.id === input.branchId);
  if (!branch) throw notFound("الفرع");
  const charge: Charge = {
    id: ctx.newId(),
    familyAccountId: family.id,
    studentId: null,
    enrollmentId: null,
    academicYearId,
    branchId: branch.id,
    feeItemId: null,
    kind: "opening_balance",
    description: input.description,
    amountMinor: input.amountMinor,
    currency: branchCurrency(db, branch.id),
    chargedOn: ctx.today,
    lifecycle: "active",
    cancelReason: null,
    cancelledBy: null,
    cancelledAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.charges.push(charge);
  settleFamily(ctx, family.id, charge.currency);
  writeAudit(ctx, {
    action: "family.opening_balance",
    entityType: "family_account",
    entityId: family.id,
    branchId: branch.id,
    after: charge,
  });
  return charge;
}

/* ---------- payer change ---------- */

/** Active charges of the student with something left, in its payer's account. */
export function unpaidChargesOf(db: MockDb, studentId: Id) {
  const family = familyOfStudent(db, studentId);
  if (!family) return [];
  const { charges, adjustments, allocations } = ledgerOf(db, family.id);
  return charges
    .filter((c) => c.studentId === studentId && c.lifecycle === "active")
    .map((c) => ({
      charge: c,
      remaining: balanceOfCharge(c, adjustments, allocations),
    }))
    .filter((x) => x.remaining > 0);
}

/**
 * The new payer takes over the student's unpaid charges: each old charge
 * gets a "نقل إلى حساب أسرة أخرى" adjustment for what is left and the new
 * account gets a charge for that amount. What was paid stays where it is.
 */
export function changePayer(
  ctx: OpContext,
  studentId: Id,
  raw: ChangePayerInput,
  branchId: Id | null,
): { moved: Id[] } {
  const parsed = ChangePayerInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات تغيير الدافع غير صالحة", parsed.error.issues);
  const { guardianId, reason } = parsed.data;
  const { db } = ctx;
  const links = db.studentGuardians.filter((l) => l.studentId === studentId);
  const target = links.find((l) => l.guardianId === guardianId);
  if (!target) throw notFound("ربط ولي الأمر");
  const previous = links.find((l) => l.isPayer);
  if (previous === target) return { moved: [] };

  const unpaid = unpaidChargesOf(db, studentId);
  const newFamily = ensureFamilyAccount(ctx, guardianId);
  const moved: Id[] = [];
  for (const { charge, remaining } of unpaid) {
    db.chargeAdjustments.push({
      id: ctx.newId(),
      chargeId: charge.id,
      kind: "payer_transfer",
      amountMinor: -remaining,
      inputMode: "amount",
      percent: null,
      presetId: null,
      reason: `نقل إلى حساب أسرة أخرى: ${reason}`,
      reversesAdjustmentId: null,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
      approvedBy: ctx.actorId,
    });
    const copy: Charge = {
      ...charge,
      id: ctx.newId(),
      familyAccountId: newFamily.id,
      amountMinor: remaining,
      description: `${charge.description} (منقول)`,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    db.charges.push(copy);
    moved.push(copy.id);
  }
  for (const l of links) {
    l.isPayer = l === target;
    l.updatedAt = ctx.now;
  }
  for (const cur of new Set(unpaid.map((u) => u.charge.currency)))
    settleFamily(ctx, newFamily.id, cur);
  writeAudit(ctx, {
    action: "student.payer_change",
    entityType: "student",
    entityId: studentId,
    branchId,
    before: { payerGuardianId: previous?.guardianId ?? null },
    after: {
      payerGuardianId: guardianId,
      familyAccountId: newFamily.id,
      movedChargeIds: moved,
      movedFromChargeIds: unpaid.map((u) => u.charge.id),
    },
    reason,
  });
  return { moved };
}

/* ---------- withdrawal ---------- */

/** The student's charges in a year (any enrollment), active only. */
export const studentYearCharges = (
  db: MockDb,
  studentId: Id,
  academicYearId: Id,
) =>
  db.charges.filter(
    (c) =>
      c.studentId === studentId &&
      c.academicYearId === academicYearId &&
      c.lifecycle === "active",
  );

/** Under waive_unpaid: an automatic waiver for what is left on each charge. */
export function applyWithdrawalWaiver(
  ctx: OpContext,
  enrollment: Enrollment,
): { waived: { currency: CurrencyCode; amountMinor: number }[] } {
  const { db } = ctx;
  const byCurrency = new Map<CurrencyCode, number>();
  for (const charge of studentYearCharges(
    db,
    enrollment.studentId,
    enrollment.academicYearId,
  )) {
    const { adjustments, allocations } = ledgerOf(db, charge.familyAccountId);
    const remaining = balanceOfCharge(charge, adjustments, allocations);
    if (remaining <= 0) continue;
    db.chargeAdjustments.push({
      id: ctx.newId(),
      chargeId: charge.id,
      kind: "withdrawal_waiver",
      amountMinor: -remaining,
      inputMode: "amount",
      percent: null,
      presetId: null,
      reason: WITHDRAWAL_WAIVER_REASON,
      reversesAdjustmentId: null,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
      approvedBy: ctx.actorId,
    });
    byCurrency.set(
      charge.currency,
      (byCurrency.get(charge.currency) ?? 0) + remaining,
    );
  }
  const waived = [...byCurrency].map(([currency, amountMinor]) => ({
    currency,
    amountMinor,
  }));
  if (waived.length > 0)
    writeAudit(ctx, {
      action: "charge.adjust",
      entityType: "enrollment",
      entityId: enrollment.id,
      branchId: enrollment.branchId,
      after: { kind: "withdrawal_waiver", waived },
      reason: WITHDRAWAL_WAIVER_REASON,
    });
  return { waived };
}
