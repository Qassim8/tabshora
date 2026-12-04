import {
  RegisterStudentInput,
  SaveAttendanceInput,
  UpdateStudentInput,
  type AttendanceSession,
  type Enrollment,
  type Guardian,
  type Id,
  type Student,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { activeEnrollment, isEnrolledOn } from "./queries";

export const formatStudentNumber = (n: number) =>
  `S-${String(n).padStart(5, "0")}`;

const normalizePhone = (p: string) => p.replace(/\D/g, "").replace(/^966/, "0");

export const findGuardianByPhone = (db: MockDb, phone: string) =>
  db.guardians.find((g) => normalizePhone(g.phone) === normalizePhone(phone));

/** Charges from the fee plan matching the enrollment's branch, year and grade. */
export function applyFeePlan(
  ctx: OpContext,
  enrollment: Enrollment,
  fromDate?: string,
): void {
  const { db } = ctx;
  const section = db.sections.find((s) => s.id === enrollment.sectionId);
  if (!section) throw notFound("الشعبة");
  const plan =
    db.feePlans.find(
      (p) =>
        p.branchId === enrollment.branchId &&
        p.academicYearId === enrollment.academicYearId &&
        p.gradeId === section.gradeId &&
        p.archivedAt === null,
    ) ??
    db.feePlans.find(
      (p) =>
        p.branchId === enrollment.branchId &&
        p.academicYearId === enrollment.academicYearId &&
        p.gradeId === null &&
        p.archivedAt === null,
    );
  if (!plan) return;
  const installments = db.feePlanInstallments
    .filter(
      (i) => i.feePlanId === plan.id && (!fromDate || i.dueDate >= fromDate),
    )
    .sort((a, b) => a.order - b.order);
  for (const inst of installments) {
    db.studentCharges.push({
      id: ctx.newId(),
      studentId: enrollment.studentId,
      enrollmentId: enrollment.id,
      branchId: enrollment.branchId,
      feeItemId: inst.feeItemId,
      feePlanInstallmentId: inst.id,
      description: inst.label,
      amountMinor: inst.amountMinor,
      currency: plan.currency,
      dueDate: inst.dueDate,
      lifecycle: "active",
      cancelReason: null,
      cancelledBy: null,
      cancelledAt: null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    });
  }
}

export function registerStudent(
  ctx: OpContext,
  raw: RegisterStudentInput,
): Student {
  const parsed = RegisterStudentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات التسجيل غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;

  const section = db.sections.find((s) => s.id === input.placement.sectionId);
  if (!section || section.archivedAt) throw notFound("الشعبة");
  if (section.academicYearId !== input.placement.academicYearId) {
    throw validation("الشعبة لا تتبع العام الدراسي المختار");
  }

  let guardian: Guardian | undefined;
  if (input.guardian.mode === "existing") {
    const { guardianId } = input.guardian;
    guardian = db.guardians.find((g) => g.id === guardianId);
    if (!guardian) throw notFound("ولي الأمر");
  } else {
    const dup = findGuardianByPhone(db, input.guardian.data.phone);
    if (dup) {
      throw conflict("يوجد ولي أمر مسجل بنفس رقم الهاتف", {
        guardianId: dup.id,
      });
    }
    guardian = {
      ...input.guardian.data,
      id: ctx.newId(),
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    db.guardians.push(guardian);
  }

  db.studentSequence += 1;
  const student: Student = {
    ...input.student,
    id: ctx.newId(),
    studentNumber: formatStudentNumber(db.studentSequence),
    status: "active",
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.students.push(student);
  db.studentGuardians.push({
    id: ctx.newId(),
    studentId: student.id,
    guardianId: guardian.id,
    relation: input.relation,
    isPayer: input.isPayer,
    isPrimaryContact: true,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  });
  const enrollment: Enrollment = {
    id: ctx.newId(),
    studentId: student.id,
    academicYearId: section.academicYearId,
    sectionId: section.id,
    branchId: section.branchId,
    status: "active",
    startDate: input.placement.startDate,
    endDate: null,
    endReason: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.enrollments.push(enrollment);
  applyFeePlan(ctx, enrollment);

  writeAudit(ctx, {
    action: "student.register",
    entityType: "student",
    entityId: student.id,
    branchId: section.branchId,
    after: student,
  });
  return student;
}

export function updateStudent(
  ctx: OpContext,
  id: Id,
  raw: UpdateStudentInput,
): Student {
  const parsed = UpdateStudentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات الطالب غير صالحة", parsed.error.issues);
  const student = ctx.db.students.find((s) => s.id === id);
  if (!student) throw notFound("الطالب");
  const before = { ...student };
  Object.assign(student, parsed.data, { updatedAt: ctx.now });
  writeAudit(ctx, {
    action: "student.update",
    entityType: "student",
    entityId: id,
    branchId: activeEnrollment(ctx.db, id)?.branchId ?? null,
    before,
    after: student,
  });
  return student;
}

/** One session per section/date/period; saving again edits it (with reason). */
export function saveAttendance(
  ctx: OpContext,
  raw: SaveAttendanceInput,
): AttendanceSession {
  const parsed = SaveAttendanceInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات الحضور غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  const section = db.sections.find((s) => s.id === input.sectionId);
  if (!section) throw notFound("الشعبة");
  if (
    new Set(input.records.map((r) => r.enrollmentId)).size !==
    input.records.length
  ) {
    throw validation("لا يُسجّل الطالب مرتين في الجلسة نفسها");
  }
  for (const r of input.records) {
    const e = db.enrollments.find((x) => x.id === r.enrollmentId);
    if (!e || e.sectionId !== section.id || !isEnrolledOn(e, input.date)) {
      throw validation("طالب غير مسجل في هذه الشعبة بهذا التاريخ");
    }
  }

  let session = db.attendanceSessions.find(
    (s) =>
      s.sectionId === section.id &&
      s.date === input.date &&
      s.period === input.period,
  );
  const isEdit = session !== undefined;
  if (isEdit && !input.editReason)
    throw validation("سبب التعديل مطلوب عند تعديل حضور مسجل");
  const before = session ? { ...session } : null;

  if (!session) {
    session = {
      id: ctx.newId(),
      sectionId: section.id,
      branchId: section.branchId,
      academicYearId: section.academicYearId,
      date: input.date,
      period: input.period,
      takenBy: ctx.actorId,
      takenAt: ctx.now,
      updatedBy: null,
      updatedAt: null,
    };
    db.attendanceSessions.push(session);
  } else {
    session.updatedBy = ctx.actorId;
    session.updatedAt = ctx.now;
  }
  const sessionId = session.id;
  for (const r of input.records) {
    const existing = db.attendanceRecords.find(
      (x) => x.sessionId === sessionId && x.enrollmentId === r.enrollmentId,
    );
    const studentId = db.enrollments.find(
      (e) => e.id === r.enrollmentId,
    )?.studentId;
    if (!studentId) throw notFound("التسجيل");
    if (existing) {
      if (existing.status !== r.status || existing.note !== r.note) {
        existing.status = r.status;
        existing.note = r.note;
        existing.editReason = input.editReason;
      }
    } else {
      db.attendanceRecords.push({
        id: ctx.newId(),
        sessionId,
        enrollmentId: r.enrollmentId,
        studentId,
        status: r.status,
        note: r.note,
        editReason: null,
      });
    }
  }
  writeAudit(ctx, {
    action: isEdit ? "attendance.update" : "attendance.create",
    entityType: "attendance_session",
    entityId: session.id,
    branchId: section.branchId,
    before,
    after: session,
    reason: input.editReason,
  });
  return session;
}
