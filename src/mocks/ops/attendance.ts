/** Saving a section's day (DEC-051). The server's is `services/attendance.ts`. */
import {
  ATTENDANCE_CHANGED,
  ATTENDANCE_REASON,
  ATTENDANCE_YEAR_ARCHIVED,
  addCount,
  attendanceDateProblem,
  editNeedsReason,
  noCounts,
  sheetProblem,
  sheetVersion,
} from "@/shared/attendance";
import { conflict, notFound, validation } from "@/shared/errors";
import {
  AttendancePolicy,
  AttendancePolicyPatch,
  SaveAttendanceInput,
  type AttendanceCounts,
  type AttendanceSession,
  type Id,
  type IsoDate,
} from "@/shared/schemas";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { parse } from "./cash";
import { isEnrolledOn } from "./queries";

export const sessionOf = (db: MockDb, sectionId: Id, date: IsoDate) =>
  db.attendanceSessions.find(
    (s) => s.sectionId === sectionId && s.date === date && s.period === 0,
  );

export const enrolledIn = (db: MockDb, sectionId: Id, date: IsoDate) =>
  db.enrollments.filter(
    (e) => e.sectionId === sectionId && isEnrolledOn(e, date),
  );

export function countsOf(db: MockDb, sessionId: Id): AttendanceCounts {
  const by = new Map<Id, AttendanceCounts>();
  for (const r of db.attendanceRecords)
    if (r.sessionId === sessionId) addCount(by, sessionId, r.status);
  return by.get(sessionId) ?? noCounts();
}

export function saveAttendance(
  ctx: OpContext,
  raw: SaveAttendanceInput,
): AttendanceSession {
  const input = parse(SaveAttendanceInput, raw);
  const { db } = ctx;
  const section = db.sections.find((s) => s.id === input.sectionId);
  const year = db.academicYears.find((y) => y.id === section?.academicYearId);
  if (!section || !year) throw notFound("الشعبة");
  if (year.archivedAt !== null) throw conflict(ATTENDANCE_YEAR_ARCHIVED);
  const why = attendanceDateProblem(input.date, ctx.today, year);
  if (why) throw validation(why);

  let session = sessionOf(db, section.id, input.date);
  if (sheetVersion(session ?? null) !== input.version)
    throw conflict(ATTENDANCE_CHANGED);
  const reason = input.editReason || null;
  if (session && !reason && editNeedsReason(input.date, ctx.today))
    throw validation(ATTENDANCE_REASON);

  const enrolled = new Map(
    enrolledIn(db, section.id, input.date).map((e) => [e.id, e.studentId]),
  );
  const wrong = sheetProblem(new Set(enrolled.keys()), input.records);
  if (wrong) throw validation(wrong);

  const before = session
    ? { ...session, counts: countsOf(db, session.id) }
    : undefined;
  if (!session) {
    session = {
      id: ctx.newId(),
      sectionId: section.id,
      branchId: section.branchId,
      academicYearId: section.academicYearId,
      date: input.date,
      period: 0,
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
  const own = new Map(
    db.attendanceRecords
      .filter((r) => r.sessionId === sessionId)
      .map((r) => [r.enrollmentId, r]),
  );
  const changes: { studentId: Id; from: string; to: string }[] = [];
  for (const r of input.records) {
    const studentId = enrolled.get(r.enrollmentId) ?? "";
    const note = r.note || null;
    const existing = own.get(r.enrollmentId);
    if (!existing) {
      db.attendanceRecords.push({
        id: ctx.newId(),
        sessionId,
        enrollmentId: r.enrollmentId,
        studentId,
        status: r.status,
        note,
        editReason: null,
      });
      continue;
    }
    if (existing.status === r.status && existing.note === note) continue;
    if (existing.status !== r.status)
      changes.push({ studentId, from: existing.status, to: r.status });
    Object.assign(existing, { status: r.status, note, editReason: reason });
  }

  // The notes stay out of the log: they may speak of a student's health.
  writeAudit(ctx, {
    action: before ? "attendance.update" : "attendance.create",
    entityType: "attendance_session",
    entityId: session.id,
    branchId: session.branchId,
    before,
    after: {
      ...session,
      counts: countsOf(db, session.id),
      ...(before ? { changes } : {}),
    },
    reason: before ? reason : null,
  });
  return session;
}

/** Who is called about a student: the primary contact, else the payer. */
export function contactOf(db: MockDb, studentId: Id) {
  const link = db.studentGuardians
    .filter((l) => l.studentId === studentId)
    .sort(
      (a, b) =>
        Number(b.isPrimaryContact) - Number(a.isPrimaryContact) ||
        Number(b.isPayer) - Number(a.isPayer) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    )[0];
  return db.guardians.find((g) => g.id === link?.guardianId) ?? null;
}

export function updateAttendancePolicy(
  ctx: OpContext,
  raw: AttendancePolicyPatch,
): AttendancePolicy {
  const patch = parse(AttendancePolicyPatch, raw);
  const { school } = ctx.db;
  const before = structuredClone(school.attendancePolicy);
  if (Object.keys(patch).length === 0) return before;
  const after = AttendancePolicy.parse({ ...before, ...patch });
  school.attendancePolicy = after;
  school.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "attendance.policy",
    entityType: "school",
    entityId: school.id,
    branchId: null,
    before,
    after,
  });
  return after;
}
