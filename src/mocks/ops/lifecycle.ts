/**
 * Transfer, withdrawal and re-enrollment (§4.3, §5.3). An enrollment is
 * closed and another opened; nothing is deleted. Money follows the family
 * account (DEC-024): a transfer keeps the old charges, a withdrawal follows
 * withdrawalPolicy (DEC-027). The caller runs these inside the kernel's
 * transaction, so a failure anywhere leaves nothing half done.
 */
import {
  ReenrollStudentInput,
  TransferStudentInput,
  WithdrawStudentInput,
  type Enrollment,
  type Id,
  type IsoDate,
  type CurrencyCode,
  type SettlementCharge,
  type SettlementPreview,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import { balanceOfCharge, netOfCharge, paidOnCharge } from "@/shared/finance";
import { genderPlacementProblem } from "@/shared/placement";
import { withdrawalReasonLabels } from "@/shared/labels";
import { addDays } from "@/shared/dates";
import { faultPoint } from "../faults";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import {
  applyWithdrawalWaiver,
  creditOf,
  familyOfStudent,
  ledgerOf,
  settleFamily,
  studentYearCharges,
} from "./family";
import { branchCurrency } from "./queries";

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
 * The child's yearly charges with the share of the family's payments on
 * each (automatic, for information) and what the withdrawal policy would do.
 * Read only.
 */
export function settlementOf(
  db: MockDb,
  enrollment: Enrollment,
  endDate: IsoDate,
  options: { canWaive: boolean; targetBranchId: Id | null },
): SettlementPreview {
  const charges = studentYearCharges(
    db,
    enrollment.studentId,
    enrollment.academicYearId,
  );
  const rows: SettlementCharge[] = charges.map((charge) => {
    const { adjustments, allocations } = ledgerOf(db, charge.familyAccountId);
    return {
      chargeId: charge.id,
      description: charge.description,
      currency: charge.currency,
      netMinor: netOfCharge(charge, adjustments),
      paidMinor: paidOnCharge(charge, allocations),
      remainingMinor: balanceOfCharge(charge, adjustments, allocations),
    };
  });
  const shares = new Map<CurrencyCode, SettlementPreview["shares"][number]>();
  for (const r of rows) {
    const s = shares.get(r.currency) ?? {
      currency: r.currency,
      netMinor: 0,
      paidMinor: 0,
      remainingMinor: 0,
    };
    s.netMinor += r.netMinor;
    s.paidMinor += r.paidMinor;
    s.remainingMinor += r.remainingMinor;
    shares.set(r.currency, s);
  }
  const policy = db.school.financePolicy;
  const family = familyOfStudent(db, enrollment.studentId) ?? null;
  const sourceCurrency = branchCurrency(db, enrollment.branchId);
  const target = options.targetBranchId
    ? branchCurrency(db, options.targetBranchId)
    : null;
  const shareList = [...shares.values()].sort((a, b) =>
    a.currency.localeCompare(b.currency),
  );
  return {
    enrollmentId: enrollment.id,
    familyAccountId: family?.id ?? null,
    endDate,
    charges: rows,
    shares: shareList,
    withdrawalPolicy: policy.withdrawalPolicy,
    refundPolicy: policy.refundPolicy,
    waiver:
      policy.withdrawalPolicy === "waive_unpaid"
        ? shareList
            .filter((s) => s.remainingMinor > 0)
            .map((s) => ({
              currency: s.currency,
              amountMinor: s.remainingMinor,
            }))
        : [],
    canWaive: options.canWaive,
    familyExcess: family
      ? [...creditOf(db, family.id)].map(([currency, amountMinor]) => ({
          currency,
          amountMinor,
        }))
      : [],
    targetCurrency:
      target !== null && target !== sourceCurrency ? target : null,
    sourceCurrency,
  };
}

function closeEnrollment(
  ctx: OpContext,
  enrollment: Enrollment,
  status: "transferred" | "withdrawn",
  endDate: IsoDate,
  reason: string,
): Enrollment {
  if (endDate < enrollment.startDate)
    throw validation("التاريخ قبل بداية التسجيل؛ اختر تاريخاً بعده");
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
 * opens one in the target section from `date`. The old charges stay on the
 * family account; the new branch's fees are the fees step's job (onEnrolled).
 */
export function transferStudent(
  ctx: OpContext,
  studentId: Id,
  academicYearId: Id,
  raw: TransferStudentInput,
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
    throw validation("تاريخ النقل يجب أن يكون بعد بداية التسجيل الحالي");
  if (input.date > ctx.today) throw validation("لا يكون تاريخ النقل بعد اليوم");

  const endDate = addDays(input.date, -1);
  const before = closeEnrollment(
    ctx,
    old,
    "transferred",
    endDate,
    input.reason,
  );
  faultPoint("transfer.afterClose");
  const opened = newEnrollment(ctx, studentId, section, input.date);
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
  options: { canWaive: boolean },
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
    throw validation("تاريخ الانسحاب قبل بداية التسجيل؛ اختر تاريخاً بعده");
  if (input.date > ctx.today)
    throw validation("لا يكون تاريخ الانسحاب بعد اليوم");

  const reason = withdrawalReasonText(input.reasonCode, input.reasonText);
  const before = closeEnrollment(ctx, enr, "withdrawn", input.date, reason);
  faultPoint("withdraw.afterClose");
  const studentBefore = { ...student };
  student.status = "withdrawn";
  student.updatedAt = ctx.now;
  // keep_full: the remaining stays family debt. waive_unpaid: an automatic
  // waiver for the unpaid part, by whoever may (otherwise the accountant).
  const waiveNow =
    db.school.financePolicy.withdrawalPolicy === "waive_unpaid" &&
    options.canWaive;
  const { waived } = waiveNow
    ? applyWithdrawalWaiver(ctx, enr)
    : { waived: [] };
  if (waived.length > 0)
    for (const key of new Set(
      studentYearCharges(db, studentId, academicYearId).map(
        (x) => `${x.familyAccountId}|${x.currency}`,
      ),
    )) {
      const [familyId = "", currency = ""] = key.split("|");
      settleFamily(ctx, familyId, currency);
    }
  writeAudit(ctx, {
    action: "enrollment.withdraw",
    entityType: "enrollment",
    entityId: enr.id,
    branchId: enr.branchId,
    before: { ...before, studentStatus: studentBefore.status },
    after: {
      ...enr,
      studentStatus: student.status,
      withdrawalPolicy: db.school.financePolicy.withdrawalPolicy,
      waived,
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
    throw validation("راجع بيانات إعادة التسجيل", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  const { section, student } = placeableSection(db, input.sectionId, studentId);
  if (student.status !== "withdrawn")
    throw conflict("إعادة التسجيل للطالب المنسحب فقط");
  const sameYear = db.enrollments.filter(
    (e) =>
      e.studentId === studentId && e.academicYearId === section.academicYearId,
  );
  if (sameYear.some((e) => e.status === "active"))
    throw conflict("للطالب قيد فعّال في هذا العام");
  const lastEnd = sameYear
    .map((e) => e.endDate)
    .filter((d): d is IsoDate => d !== null)
    .sort()
    .at(-1);
  if (lastEnd && input.startDate <= lastEnd)
    throw validation("تاريخ إعادة التسجيل يجب أن يكون بعد تاريخ الانسحاب");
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
