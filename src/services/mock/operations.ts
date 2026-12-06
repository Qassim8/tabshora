import type {
  AttendanceSheet,
  AuditLogItem,
  DashboardSummary,
  IsoDate,
} from "@/shared/schemas";
import { forbidden, notFound } from "@/shared/errors";
import { accessFilter, allows, can } from "@/shared/permissions";
import { matchesSearch } from "@/shared/text";
import { familySummaries } from "@/mocks/ops/family";
import { saveAttendance } from "@/mocks/ops/students";
import { effectiveAllocations, isEnrolledOn } from "@/mocks/ops/queries";
import type {
  AttendanceRepository,
  AuditRepository,
  DashboardRepository,
  EmployeesRepository,
  TransportRepository,
} from "../contracts";
import { byText, page, type Kernel } from "./kernel";
import { employeeListItems } from "./readModels";

export function mockAttendance(k: Kernel): AttendanceRepository {
  return {
    getSheet: (sectionId, date) =>
      k.run((): AttendanceSheet => {
        const db = k.db();
        const section = db.sections.find((s) => s.id === sectionId);
        if (!section) throw notFound("الشعبة");
        k.require("view", "attendance", {
          branchId: section.branchId,
          sectionId,
        });
        const session =
          db.attendanceSessions.find(
            (s) =>
              s.sectionId === sectionId && s.date === date && s.period === 0,
          ) ?? null;
        const records = session
          ? db.attendanceRecords.filter((r) => r.sessionId === session.id)
          : [];
        const rows = db.enrollments
          .filter((e) => e.sectionId === sectionId && isEnrolledOn(e, date))
          .map((e) => {
            const r = records.find((x) => x.enrollmentId === e.id);
            return {
              enrollmentId: e.id,
              studentId: e.studentId,
              fullName:
                db.students.find((s) => s.id === e.studentId)?.fullName ?? "",
              status: r?.status ?? null,
              note: r?.note ?? null,
            };
          })
          .sort((a, b) => a.fullName.localeCompare(b.fullName, "ar"));
        return { sectionId, date, session, rows };
      }),

    save: (input) =>
      k.run(() => {
        const db = k.db();
        const section = db.sections.find((s) => s.id === input.sectionId);
        if (!section) throw notFound("الشعبة");
        const exists = db.attendanceSessions.some(
          (s) =>
            s.sectionId === input.sectionId &&
            s.date === input.date &&
            s.period === input.period,
        );
        k.require(exists ? "update" : "create", "attendance", {
          branchId: section.branchId,
          sectionId: section.id,
        });
        return saveAttendance(k.opContext(section.branchId), input);
      }),
  };
}

export function mockTransport(k: Kernel): TransportRepository {
  return {
    listRoutes: ({ branchId }) =>
      k.run(() => {
        const f = k.access("view", "transport");
        const db = k.db();
        return db.transportRoutes
          .filter(
            (r) =>
              r.archivedAt === null &&
              allows(f, { branchId: r.branchId, routeId: r.id }) &&
              (branchId === null || r.branchId === branchId),
          )
          .map((r) => ({
            ...r,
            branchName:
              db.branches.find((b) => b.id === r.branchId)?.name ?? "",
            stopsCount: db.routeStops.filter((s) => s.routeId === r.id).length,
            activeSubscribers: db.transportSubscriptions.filter(
              (s) => s.routeId === r.id && s.status === "active",
            ).length,
          }));
      }),
    listSubscriptions: (routeId) =>
      k.run(() => {
        const db = k.db();
        const route = db.transportRoutes.find((r) => r.id === routeId);
        if (!route) throw notFound("المسار");
        k.require("view", "transport", { branchId: route.branchId, routeId });
        return db.transportSubscriptions.filter((s) => s.routeId === routeId);
      }),
  };
}

export function mockEmployees(k: Kernel): EmployeesRepository {
  return {
    list: (params) =>
      k.run(() => {
        const f = k.access("view", "employees");
        const rows = employeeListItems(k.db(), params.academicYearId).filter(
          (e) =>
            allows(f, { branchId: e.branchId }) &&
            (params.branchId === null || e.branchId === params.branchId) &&
            (!params.kind || e.kind === params.kind) &&
            (!params.specialty || e.specialty === params.specialty) &&
            matchesSearch(
              params.search ?? "",
              e.fullName,
              e.specialty,
              e.employeeNumber,
              e.phone,
            ),
        );
        return page(
          rows,
          { sortBy: "fullName", ...params },
          {
            fullName: byText((e) => e.fullName),
            hireDate: byText((e) => e.hireDate),
          },
        );
      }),
    get: (id, academicYearId) =>
      k.run(() => {
        const e = employeeListItems(k.db(), academicYearId).find(
          (x) => x.id === id,
        );
        if (!e) throw notFound("الموظف");
        k.require("view", "employees", { branchId: e.branchId });
        return e;
      }),
  };
}

export function mockAudit(k: Kernel): AuditRepository {
  return {
    list: (params) =>
      k.run(() => {
        const f = k.access("view", "audit_log");
        const db = k.db();
        const rows: AuditLogItem[] = db.auditLogs
          .filter(
            (l) =>
              (f.all ||
                (l.branchId !== null && allows(f, { branchId: l.branchId }))) &&
              (params.branchId === null || l.branchId === params.branchId) &&
              (!params.entityType || l.entityType === params.entityType) &&
              (!params.entityId || l.entityId === params.entityId),
          )
          .map((l) => ({
            ...l,
            actorName: db.users.find((u) => u.id === l.actorId)?.fullName ?? "",
          }));
        return page(
          rows,
          { sortBy: "at", sortDir: "desc", ...params },
          { at: byText((l) => l.at) },
        );
      }),
  };
}

const MONTHS_AR = [
  "ينا",
  "فبر",
  "مار",
  "أبر",
  "ماي",
  "يون",
  "يول",
  "أغس",
  "سبت",
  "أكت",
  "نوف",
  "ديس",
] as const;

export function mockDashboard(k: Kernel): DashboardRepository {
  return {
    summary: ({ branchId, academicYearId }) =>
      k.run((): DashboardSummary => {
        const { grants } = k.actor();
        const db = k.db();
        const students = accessFilter(grants, "view", "students");
        if (
          !students.all &&
          students.branchIds.size === 0 &&
          students.sectionIds.size === 0
        )
          throw forbidden();
        const inBranch = (b: string) => branchId === null || b === branchId;
        // One branch: its zone; all branches: the school's zone (DEC-011).
        const asOf = k.today(branchId);

        const enrollments = db.enrollments.filter(
          (e) =>
            e.academicYearId === academicYearId &&
            inBranch(e.branchId) &&
            allows(students, { branchId: e.branchId, sectionId: e.sectionId }),
        );
        const year = db.academicYears.find((y) => y.id === academicYearId);
        const activeIds = new Set(
          enrollments
            .filter((e) => e.status === "active")
            .map((e) => e.studentId),
        );
        const prevYearStudents = new Set(
          db.enrollments
            .filter((e) => e.academicYearId !== academicYearId)
            .map((e) => e.studentId),
        );
        const sectionIds = new Set(enrollments.map((e) => e.sectionId));

        // Attendance per day over the recorded sessions in scope.
        const sessions = db.attendanceSessions.filter(
          (s) =>
            s.academicYearId === academicYearId && sectionIds.has(s.sectionId),
        );
        const sessionDate = new Map(sessions.map((s) => [s.id, s.date]));
        const days = new Map<
          IsoDate,
          { present: number; absent: number; late: number; excused: number }
        >();
        for (const r of db.attendanceRecords) {
          const d = sessionDate.get(r.sessionId);
          if (!d) continue;
          const t = days.get(d) ?? {
            present: 0,
            absent: 0,
            late: 0,
            excused: 0,
          };
          t[r.status] += 1;
          days.set(d, t);
        }
        const attendanceByDay = [...days.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, t]) => ({ date, ...t }));
        const rateOf = (
          t:
            | { present: number; absent: number; late: number; excused: number }
            | undefined,
        ) => {
          if (!t) return null;
          const total = t.present + t.absent + t.late + t.excused;
          return total === 0
            ? null
            : Math.round(((t.present + t.late) / total) * 1000) / 10;
        };
        const last = rateOf(attendanceByDay.at(-1));
        const prev = rateOf(attendanceByDay.at(-2));

        // Active enrollments at the end of each month since the year started.
        const enrollmentByMonth: { month: string; count: number }[] = [];
        if (year) {
          const cursor = new Date(`${year.startDate.slice(0, 7)}-01T00:00:00Z`);
          const end = asOf < year.endDate ? asOf : year.endDate;
          while (cursor.toISOString().slice(0, 10) <= end) {
            const monthEnd = new Date(
              Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0),
            )
              .toISOString()
              .slice(0, 10);
            const on = monthEnd < end ? monthEnd : end;
            enrollmentByMonth.push({
              month: MONTHS_AR[cursor.getUTCMonth()] ?? "",
              count: enrollments.filter((e) => isEnrolledOn(e, on)).length,
            });
            cursor.setUTCMonth(cursor.getUTCMonth() + 1);
          }
        }

        // Money only for users allowed to see payments; never summed across currencies.
        const payments = accessFilter(grants, "view", "payments");
        // Collected = allocated on the year's visible charges; overdue is
        // the families' (DEC-026: cumulative, from their schedules).
        const charges = db.charges.filter(
          (c) =>
            year !== undefined &&
            c.academicYearId === year.id &&
            c.lifecycle === "active" &&
            inBranch(c.branchId) &&
            allows(payments, { branchId: c.branchId }),
        );
        const cids = new Set(charges.map((c) => c.id));
        const collected = new Map<string, number>();
        for (const a of effectiveAllocations(db)) {
          if (!cids.has(a.chargeId)) continue;
          const cur = charges.find((c) => c.id === a.chargeId)?.currency ?? "";
          collected.set(cur, (collected.get(cur) ?? 0) + a.amountMinor);
        }
        const overdue = new Map<string, number>();
        for (const familyId of new Set(charges.map((c) => c.familyAccountId)))
          for (const s of familySummaries(db, familyId, asOf, year?.id))
            overdue.set(
              s.currency,
              (overdue.get(s.currency) ?? 0) + s.overdueMinor,
            );
        const summaries = [...new Set([...collected.keys(), ...overdue.keys()])]
          .sort()
          .map((currency) => ({
            currency,
            paidMinor: collected.get(currency) ?? 0,
            overdueMinor: overdue.get(currency) ?? 0,
          }));

        const canAudit = can(grants, "view", "audit_log");
        const audit = accessFilter(grants, "view", "audit_log");
        const recentActivity = canAudit
          ? db.auditLogs
              .filter(
                (l) =>
                  (audit.all ||
                    (l.branchId !== null &&
                      allows(audit, { branchId: l.branchId }))) &&
                  (branchId === null || l.branchId === branchId),
              )
              .sort((a, b) => b.at.localeCompare(a.at))
              .slice(0, 8)
              .map((l) => ({
                ...l,
                actorName:
                  db.users.find((u) => u.id === l.actorId)?.fullName ?? "",
              }))
          : [];

        return {
          activeStudents: activeIds.size,
          newStudents: [...activeIds].filter((id) => !prevYearStudents.has(id))
            .length,
          withdrawnStudents: enrollments.filter((e) => e.status === "withdrawn")
            .length,
          teachers: db.employees.filter(
            (e) =>
              e.kind === "teacher" &&
              e.status === "active" &&
              inBranch(e.branchId) &&
              (allows(students, { branchId: e.branchId }) ||
                db.teacherAssignments.some(
                  (t) =>
                    t.employeeId === e.id &&
                    students.sectionIds.has(t.sectionId),
                )),
          ).length,
          activeSections: db.sections.filter(
            (s) =>
              s.academicYearId === academicYearId &&
              s.archivedAt === null &&
              inBranch(s.branchId) &&
              allows(students, { branchId: s.branchId, sectionId: s.id }),
          ).length,
          lastDayAttendanceRate: last,
          attendanceRateChange:
            last !== null && prev !== null
              ? Math.round((last - prev) * 10) / 10
              : null,
          attendanceByDay,
          enrollmentByMonth,
          collections: summaries.map((s) => ({
            currency: s.currency,
            collectedMinor: s.paidMinor,
            overdueMinor: s.overdueMinor,
          })),
          recentActivity,
        };
      }),
  };
}
