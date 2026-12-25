import {
  NO_GUARDIAN,
  addCount,
  attendanceDateProblem,
  attendanceDayOf,
  attendanceDaysOf,
  attendanceRate,
  byAbsence,
  byFollowUp,
  bySection,
  followUpFrom,
  isNotified,
  noCounts,
  sumCounts,
  totalOf,
} from "@/shared/attendance";
import { effectiveTimezone, today as dayIn } from "@/shared/dates";
import { notFound, validation } from "@/shared/errors";
import { allows, can } from "@/shared/permissions";
import { periodProblem } from "@/shared/reports";
import type {
  AbsenceRow,
  AttendanceCounts,
  AttendanceSessionInfo,
  AttendanceSession,
  AttendanceStatus,
  FollowUpRow,
  Id,
  IsoDate,
} from "@/shared/schemas";
import {
  contactOf,
  countsOf,
  enrolledIn,
  saveAttendance,
  sessionOf,
  updateAttendancePolicy,
} from "@/mocks/ops/attendance";
import { writeAudit } from "@/mocks/ops/audit";
import type { AttendanceRepository } from "../contracts";
import type { Kernel } from "./kernel";

/** Daily attendance (DEC-051), the server's `services/attendance.ts`. */
export function mockAttendance(k: Kernel): AttendanceRepository {
  const nameOf = (id: Id | null) =>
    k.db().users.find((u) => u.id === id)?.fullName ?? null;
  const infoOf = (s: AttendanceSession): AttendanceSessionInfo => ({
    takenByName: nameOf(s.takenBy) ?? "",
    takenAt: s.takenAt,
    updatedByName: nameOf(s.updatedBy),
    updatedAt: s.updatedAt,
  });
  const yearOf = (id: Id) => {
    const year = k.db().academicYears.find((y) => y.id === id);
    if (!year) throw notFound("العام الدراسي");
    return year;
  };
  /** The section with its place in the school. */
  const placeOf = (sectionId: Id) => {
    const db = k.db();
    const s = db.sections.find((x) => x.id === sectionId);
    if (!s) throw notFound("الشعبة");
    const grade = db.grades.find((g) => g.id === s.gradeId);
    const stage = db.stages.find((x) => x.id === grade?.stageId);
    return {
      section: s,
      placement: {
        sectionId: s.id,
        sectionName: s.name,
        gradeName: grade?.name ?? "",
        branchId: s.branchId,
        branchName: db.branches.find((b) => b.id === s.branchId)?.name ?? "",
      },
      order: { stageOrder: stage?.order ?? 0, gradeOrder: grade?.order ?? 0 },
    };
  };
  const maySave = (branchId: Id, sectionId: Id, recorded: boolean) =>
    can(k.actor().grants, recorded ? "update" : "create", "attendance", {
      branchId,
      sectionId,
    });

  return {
    day: ({ branchId, academicYearId, date: asked }) =>
      k.run(() => {
        const f = k.access("view", "attendance");
        const db = k.db();
        const year = yearOf(academicYearId);
        const today = k.today(branchId);
        const date = asked ?? attendanceDayOf(today, year);
        const problem = attendanceDateProblem(date, today, year);
        const open = problem === null && year.archivedAt === null;
        const sections = db.sections
          .filter(
            (s) =>
              s.academicYearId === academicYearId &&
              (branchId === null || s.branchId === branchId) &&
              allows(f, { branchId: s.branchId, sectionId: s.id }),
          )
          .flatMap((s) => {
            const session = sessionOf(db, s.id, date);
            const students = enrolledIn(db, s.id, date).length;
            if (students === 0 && !session) return [];
            const { placement, order } = placeOf(s.id);
            return [
              {
                order: { ...placement, ...order },
                row: {
                  ...placement,
                  students,
                  session: session ? infoOf(session) : null,
                  counts: session ? countsOf(db, session.id) : null,
                  canSave:
                    open &&
                    students > 0 &&
                    maySave(s.branchId, s.id, session !== undefined),
                },
              },
            ];
          })
          .sort((a, b) => bySection(a.order, b.order))
          .map((x) => x.row);
        const counts = sumCounts(
          sections.flatMap((s) => (s.counts ? [s.counts] : [])),
        );
        return {
          date,
          today,
          problem,
          sections,
          counts,
          rate: attendanceRate(counts),
        };
      }),

    getSheet: (sectionId, date) =>
      k.run(() => {
        k.access("view", "attendance");
        const db = k.db();
        const { section, placement } = placeOf(sectionId);
        k.requireRow(
          "view",
          "attendance",
          { branchId: section.branchId, sectionId },
          "الشعبة",
        );
        const year = yearOf(section.academicYearId);
        const today = k.today(section.branchId);
        const problem = attendanceDateProblem(date, today, year);
        const session = sessionOf(db, sectionId, date);
        const records = new Map(
          db.attendanceRecords
            .filter((r) => r.sessionId === session?.id)
            .map((r) => [r.enrollmentId, r]),
        );
        const rows = enrolledIn(db, sectionId, date)
          .map((e) => ({
            enrollmentId: e.id,
            studentId: e.studentId,
            fullName:
              db.students.find((s) => s.id === e.studentId)?.fullName ?? "",
            status: records.get(e.id)?.status ?? null,
            note: records.get(e.id)?.note ?? null,
          }))
          .sort((a, b) => a.fullName.localeCompare(b.fullName, "ar"));
        return {
          ...placement,
          date,
          today,
          session: session ? infoOf(session) : null,
          rows,
          canSave:
            problem === null &&
            year.archivedAt === null &&
            rows.length > 0 &&
            maySave(section.branchId, sectionId, session !== undefined),
          problem,
        };
      }),

    save: (input, key) =>
      k.write("PUT /attendance/sheet", key, input, () => {
        k.access("view", "attendance");
        const db = k.db();
        const section = db.sections.find((s) => s.id === input.sectionId);
        const scope = section && {
          branchId: section.branchId,
          sectionId: section.id,
        };
        k.requireRow("view", "attendance", scope, "الشعبة");
        k.require(
          sessionOf(db, input.sectionId, input.date) ? "update" : "create",
          "attendance",
          scope,
        );
        const ctx = k.opContext(section?.branchId ?? null);
        return k.transaction(() => saveAttendance(ctx, input));
      }),

    absences: ({ branchId, academicYearId, from, to }) =>
      k.run(() => {
        const f = k.access("view", "attendance");
        const why = periodProblem({ kind: "custom", from, to });
        if (why) throw validation(why);
        const db = k.db();
        yearOf(academicYearId);
        const sessions = new Map(
          db.attendanceSessions
            .filter(
              (s) =>
                s.academicYearId === academicYearId &&
                s.date >= from &&
                s.date <= to &&
                (branchId === null || s.branchId === branchId) &&
                allows(f, { branchId: s.branchId, sectionId: s.sectionId }),
            )
            .map((s) => [s.id, s]),
        );
        const byDay = new Map<IsoDate, AttendanceCounts>();
        const byStudent = new Map<Id, AttendanceCounts>();
        const last = new Map<
          Id,
          { seen: IsoDate; sectionId: Id; absent: IsoDate | null }
        >();
        for (const r of db.attendanceRecords) {
          const s = sessions.get(r.sessionId);
          if (!s) continue;
          addCount(byDay, s.date, r.status);
          addCount(byStudent, r.studentId, r.status);
          const l = last.get(r.studentId) ?? {
            seen: "",
            sectionId: s.sectionId,
            absent: null,
          };
          if (s.date > l.seen) {
            l.seen = s.date;
            l.sectionId = s.sectionId;
          }
          if (
            (r.status === "absent" || r.status === "excused") &&
            s.date > (l.absent ?? "")
          )
            l.absent = s.date;
          last.set(r.studentId, l);
        }
        const days = [...byDay]
          .map(([date, counts]) => ({
            date,
            counts,
            rate: attendanceRate(counts),
          }))
          .sort((a, b) => a.date.localeCompare(b.date));
        const students: AbsenceRow[] = [...byStudent]
          .filter(([, c]) => totalOf(c) > c.present)
          .map(([studentId, counts]) => ({
            studentId,
            fullName:
              db.students.find((s) => s.id === studentId)?.fullName ?? "",
            ...placeOf(last.get(studentId)?.sectionId ?? "").placement,
            counts,
            lastAbsence: last.get(studentId)?.absent ?? null,
          }))
          .sort(byAbsence);
        const counts = days.length
          ? sumCounts(days.map((d) => d.counts))
          : noCounts();
        return {
          from,
          to,
          today: k.today(branchId),
          counts,
          rate: attendanceRate(counts),
          days,
          students,
        };
      }),

    student: ({ studentId, academicYearId }) =>
      k.run(() => {
        const f = k.access("view", "attendance");
        const db = k.db();
        const year = yearOf(academicYearId);
        const reachable = db.enrollments.some(
          (e) =>
            e.studentId === studentId &&
            e.academicYearId === academicYearId &&
            allows(f, { branchId: e.branchId, sectionId: e.sectionId }),
        );
        if (!reachable) throw notFound("الطالب");
        const sessions = new Map(
          db.attendanceSessions
            .filter(
              (s) =>
                s.academicYearId === academicYearId &&
                allows(f, { branchId: s.branchId, sectionId: s.sectionId }),
            )
            .map((s) => [s.id, s.date]),
        );
        const days = db.attendanceRecords
          .flatMap((r) => {
            const date = sessions.get(r.sessionId);
            return r.studentId === studentId && date
              ? [{ date, status: r.status, note: r.note }]
              : [];
          })
          .sort((a, b) => a.date.localeCompare(b.date));
        const counts = noCounts();
        for (const d of days) counts[d.status] += 1;
        return {
          studentId,
          today: k.today(null),
          from: year.startDate,
          to: year.endDate,
          counts,
          rate: attendanceRate(counts),
          days,
        };
      }),

    register: ({ sectionId, month }) =>
      k.run(() => {
        k.access("view", "attendance");
        const db = k.db();
        const { section, placement } = placeOf(sectionId);
        k.requireRow(
          "view",
          "attendance",
          { branchId: section.branchId, sectionId },
          "الشعبة",
        );
        const dates = attendanceDaysOf(month, yearOf(section.academicYearId));
        const sessions = new Map(
          db.attendanceSessions
            .filter((s) => s.sectionId === sectionId && dates.includes(s.date))
            .map((s) => [s.id, s.date]),
        );
        const recorded = new Set(sessions.values());
        const byStudent = new Map<Id, Map<IsoDate, AttendanceStatus>>();
        for (const d of dates)
          for (const e of enrolledIn(db, sectionId, d))
            if (!byStudent.has(e.studentId))
              byStudent.set(e.studentId, new Map());
        for (const r of db.attendanceRecords) {
          const date = sessions.get(r.sessionId);
          if (!date) continue;
          const own = byStudent.get(r.studentId) ?? new Map();
          own.set(date, r.status);
          byStudent.set(r.studentId, own);
        }
        return {
          ...placement,
          month,
          today: k.today(section.branchId),
          days: dates.map((date) => ({ date, recorded: recorded.has(date) })),
          students: [...byStudent]
            .map(([studentId, own]) => {
              const counts = noCounts();
              for (const s of own.values()) counts[s] += 1;
              return {
                studentId,
                fullName:
                  db.students.find((s) => s.id === studentId)?.fullName ?? "",
                statuses: dates.map((d) => own.get(d) ?? null),
                counts,
                rate: attendanceRate(counts),
              };
            })
            .sort(
              (a, b) =>
                a.fullName.localeCompare(b.fullName, "ar") ||
                a.studentId.localeCompare(b.studentId),
            ),
        };
      }),

    followUp: ({ branchId, academicYearId }) =>
      k.run(() => {
        const f = k.access("view", "attendance");
        const { grants } = k.actor();
        const db = k.db();
        yearOf(academicYearId);
        const today = k.today(branchId);
        const policy = db.school.attendancePolicy;
        const from = followUpFrom(today, policy.windowDays);
        const sessions = new Map(
          db.attendanceSessions
            .filter(
              (s) =>
                s.academicYearId === academicYearId &&
                s.date >= from &&
                s.date <= today &&
                allows(f, { branchId: s.branchId, sectionId: s.sectionId }),
            )
            .map((s) => [s.id, s.date]),
        );
        const counted = new Map<Id, AttendanceCounts>();
        const last = new Map<Id, IsoDate>();
        for (const r of db.attendanceRecords) {
          const date = sessions.get(r.sessionId);
          if (!date) continue;
          addCount(counted, r.studentId, r.status);
          if (r.status === "absent" && date > (last.get(r.studentId) ?? ""))
            last.set(r.studentId, date);
        }
        const rows: FollowUpRow[] = [];
        for (const e of db.enrollments) {
          const scope = { branchId: e.branchId, sectionId: e.sectionId };
          const counts = counted.get(e.studentId);
          const lastAbsence = last.get(e.studentId);
          if (
            e.academicYearId !== academicYearId ||
            e.status !== "active" ||
            (branchId !== null && e.branchId !== branchId) ||
            !allows(f, scope) ||
            !counts ||
            !lastAbsence ||
            counts.absent < policy.absenceLimit
          )
            continue;
          const guardian = can(grants, "view", "guardians", scope)
            ? contactOf(db, e.studentId)
            : null;
          const notice = db.auditLogs
            .filter(
              (a) =>
                a.action === "attendance.notify" && a.entityId === e.studentId,
            )
            .sort((a, b) => b.at.localeCompare(a.at))[0];
          const zone = effectiveTimezone(
            db.school,
            db.branches.find((b) => b.id === e.branchId),
          );
          rows.push({
            studentId: e.studentId,
            fullName:
              db.students.find((s) => s.id === e.studentId)?.fullName ?? "",
            ...placeOf(e.sectionId).placement,
            counts,
            lastAbsence,
            guardian: guardian && {
              fullName: guardian.fullName,
              phone: guardian.phone,
            },
            lastNoticeAt: notice?.at ?? null,
            lastNoticeByName: nameOf(notice?.actorId ?? null),
            notified: isNotified(
              lastAbsence,
              notice ? dayIn(zone, new Date(notice.at)) : null,
            ),
            canNotify:
              guardian !== null && can(grants, "update", "attendance", scope),
          });
        }
        return { from, today, policy, rows: rows.sort(byFollowUp) };
      }),

    recordNotice: (input, key) =>
      k.write("POST /attendance/notices", key, input, () => {
        k.access("view", "attendance");
        const db = k.db();
        const e = db.enrollments.find(
          (x) =>
            x.studentId === input.studentId &&
            x.academicYearId === input.academicYearId &&
            x.status === "active",
        );
        const scope = e && { branchId: e.branchId, sectionId: e.sectionId };
        k.requireRow("view", "attendance", scope, "الطالب");
        k.require("update", "attendance", scope);
        k.require("view", "guardians", scope);
        if (!contactOf(db, input.studentId)) throw validation(NO_GUARDIAN);
        const ctx = k.opContext(e?.branchId ?? null);
        return k.transaction(() => {
          writeAudit(ctx, {
            action: "attendance.notify",
            entityType: "student",
            entityId: input.studentId,
            branchId: e?.branchId ?? null,
            after: { channel: "whatsapp" },
          });
          return { at: ctx.now };
        });
      }),

    updatePolicy: (patch) =>
      k.run(() => {
        k.require("update", "school_settings", { branchId: null });
        const ctx = k.opContext(null);
        return k.transaction(() => updateAttendancePolicy(ctx, patch));
      }),
  };
}
