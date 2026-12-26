/**
 * Registering a family (DEC-042): the guardian and every child, their fees,
 * the sibling discount over the whole family and the payment dates, in the
 * caller's `k.transaction` (one failure undoes all of it). The server does the
 * same in one database transaction; see docs/server/02-api.md.
 */
import {
  RegisterFamilyInput,
  type FamilyFeesDraft,
  type FamilyFeesParams,
  type Id,
  type IsoDate,
  type RegisterFamilyResult,
  type RegisterStudentInput,
  type Student,
} from "@/shared/schemas";
import { AppError, notFound, validation } from "@/shared/errors";
import {
  discountTarget,
  liveAdjustments,
  siblingDiscountAlerts,
  siblingOrder,
  suggestDiscounts,
  type SiblingRank,
} from "@/shared/finance";
import { siblingPositionText } from "@/shared/labels";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import {
  assertMayGrantDiscount,
  familyByGuardian,
  payerGuardianId,
  scheduleOf,
  scheduleStartOf,
  setStudentFees,
  yearNetPaid,
} from "./family";
import { siblingRanks } from "./discountAlerts";
import { priceListOf } from "./financeSettings";
import { branchCurrency } from "./queries";
import { registerStudent, type RegisterOptions } from "./students";

const VIRTUAL = (i: number) => `new-child-${i}`;

/**
 * Ranks of the family's children this year with the new ones appended: the
 * policy's order decides (a new eldest child can move the others down).
 */
function ranksWithNew(
  db: MockDb,
  guardianId: Id | null,
  academicYearId: Id,
  birthDates: readonly (IsoDate | null)[],
): { all: SiblingRank[]; earlier: SiblingRank[] } {
  const family = guardianId ? familyByGuardian(db, guardianId) : undefined;
  const earlier = family ? siblingRanks(db, family, academicYearId) : [];
  const fresh: SiblingRank[] = birthDates.map((b, i) => ({
    studentId: VIRTUAL(i),
    // Registered after every enrolled child, in the order typed.
    studentNumber: `\uffff${String(i).padStart(4, "0")}`,
    birthDate: b ?? "9999-12-31",
    firstEnrolledOn: "9999-12-31",
  }));
  return { all: [...earlier, ...fresh], earlier };
}

/** The fees step of a family being registered; nothing is written. */
export function familyFeesDraft(
  db: MockDb,
  p: {
    params: FamilyFeesParams;
    academicYearId: Id;
    branchId: Id;
    today: IsoDate;
    canGrantDiscount: boolean;
  },
): FamilyFeesDraft {
  const { params } = p;
  const currency = branchCurrency(db, p.branchId);
  const orderBy = db.school.financePolicy.siblingOrderBy;
  const family = params.guardianId
    ? familyByGuardian(db, params.guardianId)
    : undefined;
  const guardian = db.guardians.find((g) => g.id === params.guardianId);
  const { all, earlier } = ranksWithNew(
    db,
    params.guardianId,
    p.academicYearId,
    params.children.map((c) => c.birthDate),
  );
  const prices = priceListOf(db, p.academicYearId, p.branchId);
  const children = params.children.map((c, i) => {
    const section = db.sections.find((s) => s.id === c.sectionId);
    const forGrade = prices.filter(
      (x) => x.gradeId === section?.gradeId && x.currency === currency,
    );
    return {
      sectionId: c.sectionId,
      items: db.feeItems
        .filter((f) => f.archivedAt === null)
        .map((f) => ({
          feeItemId: f.id,
          name: f.name,
          kind: f.kind,
          priceMinor:
            forGrade.find((x) => x.feeItemId === f.id)?.amountMinor ?? null,
        })),
      siblingOrder: siblingOrder(all, VIRTUAL(i), orderBy),
      suggestedPresetIds: suggestDiscounts(
        { children: all },
        { studentId: VIRTUAL(i), currency },
        db.discountPresets,
        orderBy,
      ),
    };
  });
  // Earlier children who now qualify for a preset they lack (e.g. a new
  // eldest child moves them down the age order): shown, never applied here.
  const earlierWithFees = all.map((r) => {
    const charges = family
      ? db.charges.filter(
          (c) =>
            c.familyAccountId === family.id &&
            c.studentId === r.studentId &&
            c.academicYearId === p.academicYearId &&
            c.kind === "fee" &&
            c.lifecycle === "active",
        )
      : [];
    return {
      ...r,
      currency: charges[0]?.currency ?? null,
      appliedPresetIds: liveAdjustments(db.chargeAdjustments)
        .filter(
          (a) =>
            a.presetId !== null && charges.some((c) => c.id === a.chargeId),
        )
        .map((a) => a.presetId ?? ""),
    };
  });
  const earlierIds = new Set(earlier.map((e) => e.studentId));
  const alerts = siblingDiscountAlerts(
    earlierWithFees,
    db.discountPresets,
    orderBy,
    db.discountSuggestionDismissals.filter(
      (d) => d.academicYearId === p.academicYearId,
    ),
  ).filter((a) => earlierIds.has(a.studentId));
  const schedule = family
    ? scheduleOf(db, family.id, p.academicYearId, currency)
    : undefined;
  const totals = family
    ? yearNetPaid(db, family.id, p.academicYearId, currency, p.today)
    : null;
  return {
    academicYearId: p.academicYearId,
    currency,
    children,
    earlierChildren: earlier.map((e) => ({
      studentId: e.studentId,
      fullName: db.students.find((s) => s.id === e.studentId)?.fullName ?? "",
      siblingOrder: siblingOrder(all, e.studentId, orderBy),
      newlyEligiblePresetIds: alerts
        .filter((a) => a.studentId === e.studentId)
        .map((a) => a.presetId),
    })),
    presets: db.discountPresets.filter((x) => x.archivedAt === null),
    siblingOrderBy: orderBy,
    defaultSchedule: db.school.financePolicy.defaultSchedule,
    hasSchedule: (schedule?.lines.length ?? 0) > 0,
    familySchedule:
      family && totals ? { lines: schedule?.lines ?? [], ...totals } : null,
    today: p.today,
    scheduleStart: scheduleStartOf(db, p.academicYearId, p.today),
    familyAccountId: family?.id ?? null,
    guardianName: guardian?.fullName ?? null,
    canGrantDiscount: p.canGrantDiscount,
  };
}

const keyOf = (log: MockDb["auditLogs"][number]) =>
  (log.after as { idempotencyKey?: unknown } | null)?.idempotencyKey;

/**
 * The registration itself. The caller has checked who may do what and that
 * the sections share one branch and year; this writes everything or throws.
 */
export function registerFamily(
  ctx: OpContext,
  raw: RegisterFamilyInput,
  options: RegisterOptions & { withFees: boolean },
): RegisterFamilyResult {
  const parsed = RegisterFamilyInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات التسجيل غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;

  // The same key: the first answer again, nothing written.
  const done = db.auditLogs.find(
    (l) => l.action === "family.register" && keyOf(l) === input.idempotencyKey,
  );
  if (done) {
    const after = done.after as { studentIds: Id[] };
    const students = after.studentIds
      .map((id) => db.students.find((s) => s.id === id))
      .filter((s): s is Student => s !== undefined);
    return {
      guardianId: done.entityId,
      familyAccountId:
        familyByGuardian(db, done.entityId)?.id ?? null,
      students,
      replayed: true,
    };
  }

  const students: Student[] = [];
  let guardianId: Id | null = null;
  let otherId: Id | null = null;
  for (const child of input.children) {
    const registration: RegisterStudentInput = {
      student: child.student,
      guardians: [
        {
          guardian:
            guardianId === null
              ? input.guardian
              : { mode: "existing", guardianId },
          relation: input.relation,
          isPayer: true,
          isPrimaryContact: true,
        },
        ...(input.otherGuardian
          ? [
              {
                guardian:
                  otherId === null
                    ? input.otherGuardian.guardian
                    : { mode: "existing" as const, guardianId: otherId },
                relation: input.otherGuardian.relation,
                isPayer: false,
                isPrimaryContact: false,
              },
            ]
          : []),
      ],
      placement: child.placement,
      sensitive: child.sensitive,
      identity: child.identity,
      confirmDuplicateStudent: child.confirmDuplicateStudent,
    };
    const student = registerStudent(ctx, registration, options);
    students.push(student);
    guardianId ??= payerGuardianId(db, student.id);
    otherId ??=
      db.studentGuardians.find((l) => l.studentId === student.id && !l.isPayer)
        ?.guardianId ?? null;
  }
  if (guardianId === null) throw notFound("ولي الأمر");

  let familyAccountId: Id | null = null;
  if (input.fees && options.withFees) {
    const fees = input.fees;
    const year = input.children[0]?.placement.academicYearId ?? "";
    const family = familyByGuardian(db, guardianId);
    const orderBy = db.school.financePolicy.siblingOrderBy;
    const ranks = family ? siblingRanks(db, family, year) : [];
    try {
      students.forEach((student, i) => {
        const enrollment = db.enrollments.find(
          (e) => e.studentId === student.id && e.academicYearId === year,
        );
        if (!enrollment) throw notFound("تسجيل الطالب");
        const mine = fees.children[i];
        if (!mine) throw validation("رسوم كل ابن مطلوبة");
        const currency = branchCurrency(db, enrollment.branchId);
        const discounts = [];
        if (mine.applySiblingDiscount) {
          assertMayGrantDiscount(db, ctx.actorId);
          const target = discountTarget(
            mine.items.map((it) => ({
              ...it,
              kind: db.feeItems.find((f) => f.id === it.feeItemId)?.kind ?? "",
            })),
          );
          const order = siblingOrder(ranks, student.id, orderBy);
          if (target)
            for (const presetId of suggestDiscounts(
              { children: ranks },
              { studentId: student.id, currency },
              db.discountPresets,
              orderBy,
            )) {
              const p = db.discountPresets.find((x) => x.id === presetId);
              if (!p) continue;
              discounts.push({
                feeItemId: target.feeItemId,
                kind: p.kind,
                inputMode: p.type,
                amountMinor: p.type === "amount" ? Math.round(p.value) : null,
                percent: p.type === "percent" ? p.value : null,
                presetId: p.id,
                reason: `${p.name} (${siblingPositionText(order, orderBy)})`,
              });
            }
        }
        const last = i === students.length - 1;
        // The dates belong to the whole family: set once, after every charge.
        const res = setStudentFees(ctx, {
          studentId: student.id,
          enrollmentId: enrollment.id,
          items: mine.items,
          discounts,
          schedule: last ? fees.schedule : "keep",
          scheduleLines: last ? fees.scheduleLines : null,
        });
        familyAccountId = res.familyAccountId;
      });
    } catch (e) {
      // Nothing is saved; the form shows this on the fees step.
      if (e instanceof AppError)
        throw new AppError(e.code, e.message, {
          step: "fees",
          details: e.details,
        });
      throw e;
    }
  } else {
    familyAccountId = familyByGuardian(db, guardianId)?.id ?? null;
  }

  writeAudit(ctx, {
    action: "family.register",
    entityType: "guardian",
    entityId: guardianId,
    branchId: input.children[0]
      ? (db.sections.find((s) => s.id === input.children[0]?.placement.sectionId)
          ?.branchId ?? null)
      : null,
    after: {
      idempotencyKey: input.idempotencyKey,
      studentIds: students.map((s) => s.id),
      withFees: input.fees !== null && options.withFees,
    },
  });
  return {
    guardianId,
    familyAccountId: input.fees && options.withFees ? familyAccountId : null,
    students,
    replayed: false,
  };
}

