import {
  AddGuardianLinkInput,
  MAX_GUARDIANS_PER_STUDENT,
  RegisterStudentInput,
  SaveAttendanceInput,
  UpdateGuardianInput,
  UpdateStudentInput,
  UpdateStudentSensitiveInput,
  hasSensitiveContent,
  type AttendanceSession,
  type Enrollment,
  type Guardian,
  type Id,
  type RegisterGuardianInput,
  type Student,
  type StudentGuardian,
  type StudentSensitive,
} from "@/shared/schemas";
import { conflict, forbidden, notFound, validation } from "@/shared/errors";
import {
  GUARDIAN_IDENTITY_KEYS,
  hasGuardianIdentityInput,
  withoutGuardianIdentity,
} from "@/shared/identity";
import { deriveFullName } from "@/shared/names";
import { normalizePhone } from "@/shared/phone";
import { genderPlacementProblem } from "@/shared/placement";
import { normalizeArabic } from "@/shared/text";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { requireAttachment } from "./attachments";
import { cleanGuardianIdentity, cleanIdentityInput } from "./identity";
import { activeEnrollment, isEnrolledOn } from "./queries";

export const formatStudentNumber = (n: number) =>
  `S-${String(n).padStart(5, "0")}`;

/** Country code for local numbers: branch override, else the school's. */
export const countryCodeFor = (db: MockDb, branchId: Id | null): string =>
  (branchId
    ? db.branches.find((b) => b.id === branchId)?.defaultCountryCode
    : null) ?? db.school.defaultCountryCode;

/** ISO country whose rules apply to residence permits issued for this branch. */
export const countryFor = (db: MockDb, branchId: Id | null): string =>
  (branchId ? db.branches.find((b) => b.id === branchId)?.country : null) ??
  db.school.country;

/** Typed number to E.164, or a validation error naming the field. */
export function storedPhone(
  db: MockDb,
  branchId: Id | null,
  raw: string,
  label = "رقم الهاتف",
): string {
  const phone = normalizePhone(raw, countryCodeFor(db, branchId));
  if (!phone) throw validation(`${label} غير صالح`);
  return phone;
}

/** Guardians whose main or alternate number is `e164` (already normalised). */
export const guardiansWithPhone = (db: MockDb, e164: string): Guardian[] =>
  db.guardians.filter((g) => g.phone === e164 || g.altPhone === e164);

const sameStudent = (a: { fullName: string; birthDate: string }, b: typeof a) =>
  a.birthDate === b.birthDate &&
  normalizeArabic(a.fullName) === normalizeArabic(b.fullName);

/** Students with the same name and birth date (possible duplicate entry). */
export const findDuplicateStudents = (
  db: MockDb,
  candidate: { fullName: string; birthDate: string },
): Student[] => db.students.filter((s) => sameStudent(s, candidate));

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

export type RegisterOptions = {
  /** The caller holds `student_sensitive:update` for this branch. */
  canWriteSensitive: boolean;
  /** The caller holds `student_identity:update` for this branch. */
  canWriteIdentity: boolean;
  /** Apply the branch fee plan (the import does not: fees module's job). */
  applyFees?: boolean;
  /** One audit entry per student (the import writes one for the batch). */
  audit?: boolean;
};

/**
 * Student + guardians + links + enrollment as one transaction: everything is
 * validated and built first, and the tables are touched only at the end, so a
 * rejection leaves no partial data (like a PostgreSQL transaction rollback).
 */
export function registerStudent(
  ctx: OpContext,
  raw: RegisterStudentInput,
  options: RegisterOptions,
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
  const year = db.academicYears.find((y) => y.id === section.academicYearId);
  if (!year || year.archivedAt !== null)
    throw conflict("العام الدراسي مؤرشف: لا يمكن التسجيل فيه");
  const branch = db.branches.find((b) => b.id === section.branchId);
  if (!branch || branch.archivedAt || branch.status !== "active")
    throw conflict("الفرع غير متاح للتسجيل");

  const genderProblem = genderPlacementProblem(
    input.student.gender,
    section,
    branch.genderPolicy,
  );
  if (genderProblem) throw validation(genderProblem);
  if (input.student.photoAttachmentId)
    requireAttachment(db, input.student.photoAttachmentId);

  if (!input.confirmDuplicateStudent) {
    const dup = findDuplicateStudents(db, {
      fullName: deriveFullName(input.student),
      birthDate: input.student.birthDate,
    })[0];
    if (dup) {
      throw conflict("يوجد طالب بالاسم وتاريخ الميلاد نفسيهما", {
        studentId: dup.id,
      });
    }
  }

  if (hasSensitiveContent(input.sensitive) && !options.canWriteSensitive)
    throw forbidden("ليست لديك صلاحية تسجيل البيانات الحساسة");

  const identityInput = input.identity
    ? cleanIdentityInput(db, branch.id, input.identity)
    : null;
  const hasIdentity =
    identityInput !== null &&
    Object.values(identityInput).some((v) => v !== null);
  if (hasIdentity && !options.canWriteIdentity)
    throw forbidden("ليست لديك صلاحية تسجيل بيانات الهوية");

  /* guardians: resolve existing ones, build new ones (not stored yet) */
  const newGuardians: Guardian[] = [];
  const resolved: { guardian: Guardian; link: RegisterGuardianInput }[] = [];
  for (const entry of input.guardians) {
    if (entry.guardian.mode === "existing") {
      const { guardianId } = entry.guardian;
      const guardian = db.guardians.find((g) => g.id === guardianId);
      if (!guardian) throw notFound("ولي الأمر");
      resolved.push({ guardian, link: entry });
      continue;
    }
    const data = entry.guardian.data;
    const phone = storedPhone(db, branch.id, data.phone, "رقم هاتف ولي الأمر");
    const altPhone =
      data.altPhone === null || data.altPhone.trim() === ""
        ? null
        : storedPhone(db, branch.id, data.altPhone, "الرقم البديل");
    const dup =
      guardiansWithPhone(db, phone)[0] ??
      newGuardians.find((g) => g.phone === phone);
    if (dup && !entry.guardian.confirmDuplicatePhone) {
      throw conflict("يوجد ولي أمر مسجل بنفس رقم الهاتف", {
        guardianId: dup.id,
      });
    }
    const guardian: Guardian = {
      ...cleanGuardianIdentity(db, branch.id, data),
      phone,
      altPhone,
      id: ctx.newId(),
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    newGuardians.push(guardian);
    resolved.push({ guardian, link: entry });
  }
  if (new Set(resolved.map((r) => r.guardian.id)).size !== resolved.length)
    throw validation("لا يُضاف ولي الأمر نفسه مرتين");

  /* build */
  const studentNumber = formatStudentNumber(db.studentSequence + 1);
  const student: Student = {
    ...input.student,
    fullName: deriveFullName(input.student),
    phone:
      input.student.phone === null
        ? null
        : storedPhone(db, branch.id, input.student.phone, "هاتف الطالب"),
    id: ctx.newId(),
    studentNumber,
    status: "active",
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  const primaryIdx = Math.max(
    0,
    resolved.findIndex((r) => r.link.isPrimaryContact),
  );
  const payerIdx = resolved.findIndex((r) => r.link.isPayer);
  const links: StudentGuardian[] = resolved.map((r, i) => ({
    id: ctx.newId(),
    studentId: student.id,
    guardianId: r.guardian.id,
    relation: r.link.relation,
    isPayer: r.link.isPayer,
    // No explicit contact chosen: the payer is the one we call.
    isPrimaryContact: resolved.some((x) => x.link.isPrimaryContact)
      ? i === primaryIdx
      : i === payerIdx,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  }));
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

  /* commit */
  db.studentSequence += 1;
  db.guardians.push(...newGuardians);
  db.students.push(student);
  db.studentGuardians.push(...links);
  db.enrollments.push(enrollment);
  if (hasSensitiveContent(input.sensitive) && input.sensitive) {
    db.studentSensitive.push({
      ...input.sensitive,
      id: ctx.newId(),
      studentId: student.id,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    });
  }
  if (hasIdentity && identityInput) {
    db.studentIdentity.push({
      ...identityInput,
      id: ctx.newId(),
      studentId: student.id,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    });
  }
  if (options.applyFees ?? true) applyFeePlan(ctx, enrollment);
  if (options.audit === false) return student;

  for (const g of newGuardians) {
    writeAudit(ctx, {
      action: "guardian.create",
      entityType: "guardian",
      entityId: g.id,
      branchId: section.branchId,
      after: withoutGuardianIdentity(g),
    });
  }
  writeAudit(ctx, {
    action: "student.register",
    entityType: "student",
    entityId: student.id,
    branchId: section.branchId,
    after: {
      ...student,
      guardianIds: links.map((l) => l.guardianId),
      payerGuardianId: links.find((l) => l.isPayer)?.guardianId ?? null,
      sectionId: section.id,
    },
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
  const nextParts = { ...student, ...parsed.data };
  const next = { ...nextParts, fullName: deriveFullName(nextParts) };
  if (
    ctx.db.students.some((s) => s.id !== id && sameStudent(s, next)) &&
    (next.fullName !== student.fullName || next.birthDate !== student.birthDate)
  ) {
    throw conflict("يوجد طالب آخر بالاسم وتاريخ الميلاد نفسيهما");
  }
  if (parsed.data.photoAttachmentId)
    requireAttachment(ctx.db, parsed.data.photoAttachmentId);
  const before = { ...student };
  const { phone: rawPhone, ...rest } = parsed.data;
  const patch: Partial<Student> = { ...rest };
  if (rawPhone !== undefined) {
    patch.phone =
      rawPhone === null
        ? null
        : storedPhone(
            ctx.db,
            activeEnrollment(ctx.db, id)?.branchId ?? null,
            rawPhone,
            "هاتف الطالب",
          );
  }
  Object.assign(student, patch, {
    fullName: next.fullName,
    updatedAt: ctx.now,
  });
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

/**
 * Health/private notes. The audit entry lists which fields changed but never
 * their text: the audit log is visible to people without `student_sensitive`.
 */
export function updateStudentSensitive(
  ctx: OpContext,
  studentId: Id,
  raw: UpdateStudentSensitiveInput,
): StudentSensitive {
  const parsed = UpdateStudentSensitiveInput.safeParse(raw);
  if (!parsed.success)
    throw validation("البيانات الحساسة غير صالحة", parsed.error.issues);
  if (!ctx.db.students.some((s) => s.id === studentId))
    throw notFound("الطالب");
  const clean = (v: string | null) =>
    v === null || v.trim() === "" ? null : v.trim();
  const values = {
    allergies: clean(parsed.data.allergies),
    chronicConditions: clean(parsed.data.chronicConditions),
    medications: clean(parsed.data.medications),
    otherNotes: clean(parsed.data.otherNotes),
    pickupRestrictions: parsed.data.pickupRestrictions,
  };
  let row = ctx.db.studentSensitive.find((r) => r.studentId === studentId);
  const textKeys = [
    "allergies",
    "chronicConditions",
    "medications",
    "otherNotes",
  ] as const;
  const changed: string[] = textKeys.filter(
    (k) => (row?.[k] ?? null) !== values[k],
  );
  if (
    JSON.stringify(row?.pickupRestrictions ?? []) !==
    JSON.stringify(values.pickupRestrictions)
  )
    changed.push("pickupRestrictions");
  if (row) {
    Object.assign(row, values, { updatedAt: ctx.now });
  } else {
    row = {
      ...values,
      id: ctx.newId(),
      studentId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    ctx.db.studentSensitive.push(row);
  }
  if (changed.length > 0) {
    writeAudit(ctx, {
      action: "student.sensitive.update",
      entityType: "student",
      entityId: studentId,
      branchId: activeEnrollment(ctx.db, studentId)?.branchId ?? null,
      after: { changedFields: changed },
    });
  }
  return row;
}

/* ---------- guardians ---------- */

export function updateGuardian(
  ctx: OpContext,
  id: Id,
  raw: UpdateGuardianInput,
  branchId: Id | null,
): Guardian {
  const parsed = UpdateGuardianInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات ولي الأمر غير صالحة", parsed.error.issues);
  const guardian = ctx.db.guardians.find((g) => g.id === id);
  if (!guardian) throw notFound("ولي الأمر");
  const { phone: rawPhone, altPhone: rawAlt, ...rest } = parsed.data;
  const patch: Partial<Guardian> = hasGuardianIdentityInput(rest)
    ? cleanGuardianIdentity(ctx.db, branchId, rest, guardian)
    : { ...rest };
  if (rawPhone !== undefined) {
    const phone = storedPhone(ctx.db, branchId, rawPhone, "رقم هاتف ولي الأمر");
    const dup = guardiansWithPhone(ctx.db, phone).find((g) => g.id !== id);
    if (dup) {
      throw conflict("رقم الهاتف مسجل لولي أمر آخر", { guardianId: dup.id });
    }
    patch.phone = phone;
  }
  if (rawAlt !== undefined) {
    patch.altPhone =
      rawAlt === null || rawAlt.trim() === ""
        ? null
        : storedPhone(ctx.db, branchId, rawAlt, "الرقم البديل");
  }
  const before = { ...guardian };
  Object.assign(guardian, patch, { updatedAt: ctx.now });
  // Identity values never enter the audit log (DEC-012): field names only.
  writeAudit(ctx, {
    action: "guardian.update",
    entityType: "guardian",
    entityId: id,
    branchId,
    before: withoutGuardianIdentity(before),
    after: withoutGuardianIdentity(guardian),
  });
  const identityChanged = GUARDIAN_IDENTITY_KEYS.filter(
    (k) => k in patch && before[k] !== guardian[k],
  );
  if (identityChanged.length > 0) {
    writeAudit(ctx, {
      action: "guardian.identity.update",
      entityType: "guardian",
      entityId: id,
      branchId,
      after: { changedFields: identityChanged },
    });
  }
  return guardian;
}

const linksOf = (db: MockDb, studentId: Id) =>
  db.studentGuardians.filter((l) => l.studentId === studentId);

/** Link an existing or new guardian to a student. Never the payer: use setPayer. */
export function linkGuardian(
  ctx: OpContext,
  studentId: Id,
  raw: AddGuardianLinkInput,
  branchId: Id | null,
): StudentGuardian {
  const parsed = AddGuardianLinkInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات الربط غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  if (!db.students.some((s) => s.id === studentId)) throw notFound("الطالب");
  const existing = linksOf(db, studentId);
  if (existing.length >= MAX_GUARDIANS_PER_STUDENT)
    throw validation(`الحد الأقصى ${MAX_GUARDIANS_PER_STUDENT} أولياء أمور`);

  let guardian: Guardian | undefined;
  if (input.guardian.mode === "existing") {
    const { guardianId } = input.guardian;
    guardian = db.guardians.find((g) => g.id === guardianId);
    if (!guardian) throw notFound("ولي الأمر");
  } else {
    const data = input.guardian.data;
    const phone = storedPhone(db, branchId, data.phone, "رقم هاتف ولي الأمر");
    const dup = guardiansWithPhone(db, phone)[0];
    if (dup && !input.guardian.confirmDuplicatePhone) {
      throw conflict("يوجد ولي أمر مسجل بنفس رقم الهاتف", {
        guardianId: dup.id,
      });
    }
    guardian = {
      ...cleanGuardianIdentity(db, branchId, data),
      phone,
      altPhone:
        data.altPhone === null || data.altPhone.trim() === ""
          ? null
          : storedPhone(db, branchId, data.altPhone, "الرقم البديل"),
      id: ctx.newId(),
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    };
    db.guardians.push(guardian);
    writeAudit(ctx, {
      action: "guardian.create",
      entityType: "guardian",
      entityId: guardian.id,
      branchId,
      after: withoutGuardianIdentity(guardian),
    });
  }
  if (existing.some((l) => l.guardianId === guardian.id))
    throw conflict("ولي الأمر مرتبط بهذا الطالب بالفعل");

  if (input.isPrimaryContact) {
    for (const l of existing) l.isPrimaryContact = false;
  }
  const link: StudentGuardian = {
    id: ctx.newId(),
    studentId,
    guardianId: guardian.id,
    relation: input.relation,
    isPayer: false,
    isPrimaryContact: input.isPrimaryContact || existing.length === 0,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.studentGuardians.push(link);
  writeAudit(ctx, {
    action: "student.guardian.link",
    entityType: "student",
    entityId: studentId,
    branchId,
    after: {
      guardianId: guardian.id,
      relation: link.relation,
      isPrimaryContact: link.isPrimaryContact,
    },
  });
  return link;
}

export function unlinkGuardian(
  ctx: OpContext,
  studentId: Id,
  guardianId: Id,
  branchId: Id | null,
): void {
  const { db } = ctx;
  const links = linksOf(db, studentId);
  const link = links.find((l) => l.guardianId === guardianId);
  if (!link) throw notFound("ربط ولي الأمر");
  if (links.length === 1)
    throw conflict("يجب أن يبقى للطالب ولي أمر واحد على الأقل");
  if (link.isPayer)
    throw conflict("هذا هو الدافع للرسوم: غيّر الدافع إلى ولي أمر آخر أولاً");
  db.studentGuardians.splice(db.studentGuardians.indexOf(link), 1);
  if (link.isPrimaryContact) {
    const next = links.find((l) => l.isPayer) ?? links.find((l) => l !== link);
    if (next) next.isPrimaryContact = true;
  }
  writeAudit(ctx, {
    action: "student.guardian.unlink",
    entityType: "student",
    entityId: studentId,
    branchId,
    before: { guardianId, relation: link.relation },
  });
}

/** Exactly one payer per student: moving the role never leaves two or none. */
export function setPayer(
  ctx: OpContext,
  studentId: Id,
  guardianId: Id,
  branchId: Id | null,
): void {
  const links = linksOf(ctx.db, studentId);
  const target = links.find((l) => l.guardianId === guardianId);
  if (!target) throw notFound("ربط ولي الأمر");
  const previous = links.find((l) => l.isPayer);
  if (previous === target) return;
  for (const l of links) {
    l.isPayer = l === target;
    l.updatedAt = ctx.now;
  }
  writeAudit(ctx, {
    action: "student.payer.change",
    entityType: "student",
    entityId: studentId,
    branchId,
    before: { payerGuardianId: previous?.guardianId ?? null },
    after: { payerGuardianId: guardianId },
  });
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
