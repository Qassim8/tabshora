/**
 * Transfer, withdrawal and re-enrollment (§4.3, §5.3). An enrollment is
 * closed and another opened; charges are cancelled, never deleted. The caller
 * runs these inside the kernel's transaction, so a failure anywhere leaves
 * nothing half done.
 */
import {
  ReenrollStudentInput,
  TransferStudentInput,
  WithdrawStudentInput,
  type Enrollment,
  type Id,
  type IsoDate,
  type SettlementCharge,
  type SettlementKind,
  type SettlementPreview,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import {
  balanceOfCharge,
  deriveChargeStatus,
  netOfCharge,
  paidOnCharge,
  studentAccountSummary,
} from "@/shared/finance";
import { genderPlacementProblem } from "@/shared/placement";
import { withdrawalReasonLabels } from "@/shared/labels";
import { addDays } from "@/shared/dates";
import { faultPoint } from "../faults";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { cancelCharge } from "./charges";
import { branchCurrency, effectiveAllocations } from "./queries";

/** The student's open enrollment in the year, or a conflict. */
export function openEnrollment(
  db: MockDb,
  studentId: Id,
  academicYearId: Id,
): Enrollment {
  const enr = db.enrollments.find(
    (e) =>
      e.studentId === studentId &&
      e.academicYearId === academicYearId &&
      e.status === "active",
  );
  if (!enr) throw conflict("لا يوجد قيد فعّال للطالب في هذا العام الدراسي");
  return enr;
}

/** Year must be open, branch active, gender rule kept (capacity only warns). */
export function placeableSection(db: MockDb, sectionId: Id, studentId: Id) {
  const section = db.sections.find((s) => s.id === sectionId);
  if (!section || section.archivedAt) throw notFound("الشعبة");
  const year = db.academicYears.find((y) => y.id === section.academicYearId);
  if (!year || year.archivedAt !== null)
    throw conflict("العام الدراسي مؤرشف: لا يمكن التسجيل فيه");
  const branch = db.branches.find((b) => b.id === section.branchId);
  if (!branch || branch.archivedAt || branch.status !== "active")
    throw conflict("الفرع غير متاح للتسجيل");
  const student = db.students.find((s) => s.id === studentId);
  if (!student) throw notFound("الطالب");
  const problem = genderPlacementProblem(
    student.gender,
    section,
    branch.genderPolicy,
  );
  if (problem) throw validation(problem);
  return { section, branch, student };
}

/**
 * Where each active charge of the enrollment ends up if it closes on
 * `endDate`. Read only; also used by the service to re-check what the user
 * chose to cancel.
 */
export function settlementOf(
  db: MockDb,
  enrollment: Enrollment,
  endDate: IsoDate,
  options: { canCancel: boolean; targetBranchId: Id | null },
): SettlementPreview {
  const charges = db.studentCharges
    .filter((c) => c.enrollmentId === enrollment.id && c.lifecycle === "active")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const ids = new Set(charges.map((c) => c.id));
  const adjustments = db.chargeAdjustments.filter((a) => ids.has(a.chargeId));
  const allocations = effectiveAllocations(db).filter((a) =>
    ids.has(a.chargeId),
  );
  const drafts = new Set(
    db.payments.filter((p) => p.status === "draft").map((p) => p.id),
  );
  const draftOn = new Set(
    db.paymentAllocations
      .filter((a) => drafts.has(a.paymentId))
      .map((a) => a.chargeId),
  );

  const rows: SettlementCharge[] = charges.map((charge) => {
    const net = netOfCharge(charge, adjustments).amountMinor;
    const paid = paidOnCharge(charge, allocations).amountMinor;
    const remaining = balanceOfCharge(
      charge,
      adjustments,
      allocations,
    ).amountMinor;
    const future = charge.dueDate > endDate;
    const kind: SettlementKind = future
      ? paid > 0
        ? "prepaid"
        : "future"
      : remaining > 0
        ? "debt"
        : "settled";
    const blockedReason =
      paid > 0
        ? "عليه مبلغ مدفوع؛ لا يُلغى (لا استرداد في الإصدار الأول)"
        : draftOn.has(charge.id)
          ? "عليه سند مسودة؛ ألغِ السند أولاً"
          : null;
    return {
      chargeId: charge.id,
      description: charge.description,
      dueDate: charge.dueDate,
      currency: charge.currency,
      netMinor: net,
      paidMinor: paid,
      remainingMinor: remaining,
      status: deriveChargeStatus(charge, adjustments, allocations, endDate),
      kind,
      blockedReason,
    };
  });

  const sourceCurrency = branchCurrency(db, enrollment.branchId);
  const target = options.targetBranchId
    ? branchCurrency(db, options.targetBranchId)
    : null;
  return {
    enrollmentId: enrollment.id,
    endDate,
    charges: rows,
    summary: studentAccountSummary(charges, adjustments, allocations, addDays(endDate, 1)),
    canCancel: options.canCancel,
    targetCurrency: target !== null && target !== sourceCurrency ? target : null,
    sourceCurrency,
  };
}

/** Only future charges nothing was paid on, of this enrollment. */
function cancelChosen(
  ctx: OpContext,
  preview: SettlementPreview,
  chargeIds: readonly Id[],
  reason: string,
): void {
  for (const id of new Set(chargeIds)) {
    const row = preview.charges.find((c) => c.chargeId === id);
    if (!row) throw validation("قسط لا يتبع هذا القيد");
    if (row.kind !== "future")
      throw validation(
        `«${row.description}» ليس قسطاً مستقبلياً غير مدفوع؛ لا يُلغى هنا`,
      );
    if (row.blockedReason) throw conflict(row.blockedReason);
    cancelCharge(ctx, id, { reason });
  }
}

function closeEnrollment(
  ctx: OpContext,
  enrollment: Enrollment,
  status: "transferred" | "withdrawn",
  endDate: IsoDate,
  reason: string,
): Enrollment {
  if (endDate < enrollment.startDate)
    throw validation("لا يُغلق القيد قبل تاريخ بدايته");
  const before = { ...enrollment };
  enrollment.status = status;
  enrollment.endDate = endDate;
  enrollment.endReason = reason;
  enrollment.updatedAt = ctx.now;
  return before;
}

function newEnrollment(
  ctx: OpContext,
  studentId: Id,
  section: { id: Id; branchId: Id; academicYearId: Id },
  startDate: IsoDate,
): Enrollment {
  const row: Enrollment = {
    id: ctx.newId(),
    studentId,
    academicYearId: section.academicYearId,
    sectionId: section.id,
    branchId: section.branchId,
    status: "active",
    startDate,
    endDate: null,
    endReason: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  ctx.db.enrollments.push(row);
  return row;
}

export type LifecycleResult = { closed: Enrollment; opened: Enrollment | null };

/**
 * Closes the open enrollment (transferred, ending the day before `date`) and
 * opens one in the target section from `date`. Fees for the new branch are
 * the fees module's job (not applied here).
 */
export function transferStudent(
  ctx: OpContext,
  studentId: Id,
  academicYearId: Id,
  raw: TransferStudentInput,
  options: { canCancel: boolean },
): LifecycleResult {
  const parsed = TransferStudentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات النقل غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  const old = openEnrollment(db, studentId, academicYearId);
  const { section } = placeableSection(db, input.toSectionId, studentId);
  if (section.academicYearId !== academicYearId)
    throw validation("النقل داخل العام الدراسي نفسه فقط");
  if (section.id === old.sectionId)
    throw validation("الطالب في هذه الشعبة بالفعل");
  if (input.date <= old.startDate)
    throw validation("تاريخ النقل يجب أن يكون بعد بداية القيد الحالي");
  if (input.date > ctx.today)
    throw validation("لا يكون تاريخ النقل بعد اليوم");
  if (input.cancelChargeIds.length > 0 && !options.canCancel)
    throw validation("ليست لديك صلاحية إلغاء الأقساط");

  const endDate = addDays(input.date, -1);
  const preview = settlementOf(db, old, endDate, {
    canCancel: options.canCancel,
    targetBranchId: section.branchId,
  });
  const before = closeEnrollment(ctx, old, "transferred", endDate, input.reason);
  faultPoint("transfer.afterClose");
  const opened = newEnrollment(ctx, studentId, section, input.date);
  cancelChosen(ctx, preview, input.cancelChargeIds, `نقل الطالب: ${input.reason}`);
  writeAudit(ctx, {
    action: "enrollment.transfer",
    entityType: "enrollment",
    entityId: old.id,
    branchId: old.branchId,
    before,
    after: {
      ...old,
      newEnrollmentId: opened.id,
      toBranchId: opened.branchId,
      toSectionId: opened.sectionId,
      cancelledChargeIds: input.cancelChargeIds,
    },
    reason: input.reason,
  });
  return { closed: old, opened };
}

export const withdrawalReasonText = (
  code: keyof typeof withdrawalReasonLabels,
  text: string,
) =>
  code === "other"
    ? text
    : text
      ? `${withdrawalReasonLabels[code]}: ${text}`
      : withdrawalReasonLabels[code];

/** Closes the enrollment (withdrawn, last day = date) and marks the student. */
export function withdrawStudent(
  ctx: OpContext,
  studentId: Id,
  academicYearId: Id,
  raw: WithdrawStudentInput,
  options: { canCancel: boolean },
): LifecycleResult {
  const parsed = WithdrawStudentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات الانسحاب غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  const enr = openEnrollment(db, studentId, academicYearId);
  const student = db.students.find((s) => s.id === studentId);
  if (!student) throw notFound("الطالب");
  if (input.date < enr.startDate)
    throw validation("تاريخ الانسحاب قبل بداية القيد");
  if (input.date > ctx.today)
    throw validation("لا يكون تاريخ الانسحاب بعد اليوم");
  if (input.cancelChargeIds.length > 0 && !options.canCancel)
    throw validation("ليست لديك صلاحية إلغاء الأقساط");

  const reason = withdrawalReasonText(input.reasonCode, input.reasonText);
  const preview = settlementOf(db, enr, input.date, {
    canCancel: options.canCancel,
    targetBranchId: null,
  });
  const before = closeEnrollment(ctx, enr, "withdrawn", input.date, reason);
  faultPoint("withdraw.afterClose");
  const studentBefore = { ...student };
  student.status = "withdrawn";
  student.updatedAt = ctx.now;
  cancelChosen(ctx, preview, input.cancelChargeIds, `انسحاب الطالب: ${reason}`);
  writeAudit(ctx, {
    action: "enrollment.withdraw",
    entityType: "enrollment",
    entityId: enr.id,
    branchId: enr.branchId,
    before: { ...before, studentStatus: studentBefore.status },
    after: {
      ...enr,
      studentStatus: student.status,
      cancelledChargeIds: input.cancelChargeIds,
    },
    reason,
  });
  return { closed: enr, opened: null };
}

/** A new enrollment for a withdrawn student; the old one stays closed. */
export function reenrollStudent(
  ctx: OpContext,
  studentId: Id,
  raw: ReenrollStudentInput,
): Enrollment {
  const parsed = ReenrollStudentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات إعادة القيد غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  const { section, student } = placeableSection(db, input.sectionId, studentId);
  if (student.status !== "withdrawn")
    throw conflict("إعادة القيد للطالب المنسحب فقط");
  const sameYear = db.enrollments.filter(
    (e) => e.studentId === studentId && e.academicYearId === section.academicYearId,
  );
  if (sameYear.some((e) => e.status === "active"))
    throw conflict("للطالب قيد فعّال في هذا العام");
  const lastEnd = sameYear
    .map((e) => e.endDate)
    .filter((d): d is IsoDate => d !== null)
    .sort()
    .at(-1);
  if (lastEnd && input.startDate <= lastEnd)
    throw validation("تاريخ إعادة القيد يجب أن يكون بعد تاريخ الانسحاب");
  const studentBefore = { ...student };
  const opened = newEnrollment(ctx, studentId, section, input.startDate);
  faultPoint("reenroll.afterOpen");
  student.status = "active";
  student.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "enrollment.reenroll",
    entityType: "enrollment",
    entityId: opened.id,
    branchId: opened.branchId,
    before: { studentStatus: studentBefore.status },
    after: { ...opened, studentStatus: student.status },
    reason: input.reason || null,
  });
  return opened;
}
