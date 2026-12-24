import {
  addCount,
  attendanceDateProblem,
  attendanceDayOf,
  attendanceRate,
  byAbsence,
  bySection,
  noCounts,
  sumCounts,
  totalOf,
} from "@/shared/attendance";
import { notFound, validation } from "@/shared/errors";
import { allows, can } from "@/shared/permissions";
import { periodProblem } from "@/shared/reports";
import type {
  AbsenceRow,
  AttendanceCounts,
  AttendanceSessionInfo,
  AttendanceSession,
  Id,
  IsoDate,
} from "@/shared/schemas";
import {
  countsOf,
  enrolledIn,
  saveAttendance,
  sessionOf,
} from "@/mocks/ops/attendance";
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
  };
}
