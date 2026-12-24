import { HOME_ACTIVITY, moneyFigures, studentFigures } from "@/shared/dashboard";
import { forbidden, notFound } from "@/shared/errors";
import { accessFilter, allows, isEmpty } from "@/shared/permissions";
import { OVERSIGHT_ACTIONS, reportPeriod } from "@/shared/reports";
import { categoryOfExpense } from "@/mocks/ops/cash";
import { dueFacts, ledgerOfBranches, reportBranches } from "@/mocks/ops/reports";
import type { DashboardRepository } from "../contracts";
import type { Kernel } from "./kernel";

/** The figures of «الرئيسية» (DEC-051), the server's `services/dashboard.ts`. */
export function mockDashboard(k: Kernel): DashboardRepository {
  return {
    money: ({ branchId }) =>
      k.run(() => {
        k.requireModule("fees");
        const f = k.access("view", "reports");
        const db = k.db();
        const today = k.today(branchId);
        const branches = reportBranches(
          db,
          branchId,
          (id) => id !== null && allows(f, { branchId: id }),
        );
        const category = categoryOfExpense(db);
        return {
          today,
          month: today.slice(0, 7),
          currencies: moneyFigures({
            today,
            currencies: [...new Set(branches.map((b) => b.currency))].sort(),
            facts: ledgerOfBranches(db, branches).map((m) => ({
              ...m,
              category:
                m.sourceType === "expense" && m.sourceId
                  ? category(m.sourceId)
                  : null,
            })),
            due: dueFacts(db, reportPeriod("month", today), today, branches),
          }),
        };
      }),

    students: ({ branchId, academicYearId }) =>
      k.run(() => {
        const f = k.access("view", "students");
        const db = k.db();
        const year = db.academicYears.find((y) => y.id === academicYearId);
        if (!year) throw notFound("العام الدراسي");
        const sections = new Map(
          db.sections
            .filter(
              (s) =>
                s.academicYearId === academicYearId &&
                (branchId === null || s.branchId === branchId) &&
                allows(f, { branchId: s.branchId, sectionId: s.id }),
            )
            .map((s) => [s.id, s]),
        );
        const earlier = new Set(
          db.academicYears
            .filter((y) => y.startDate < year.startDate)
            .map((y) => y.id),
        );
        const returning = new Set(
          db.enrollments
            .filter((e) => earlier.has(e.academicYearId))
            .map((e) => e.studentId),
        );
        const stageOrder = new Map(db.stages.map((s) => [s.id, s.order]));
        return studentFigures({
          today: k.today(branchId),
          year,
          placements: db.enrollments.flatMap((e) => {
            const section = sections.get(e.sectionId);
            const student = db.students.find((s) => s.id === e.studentId);
            return section && student
              ? [
                  {
                    studentId: e.studentId,
                    gender: student.gender,
                    gradeId: section.gradeId,
                    active: e.status === "active",
                    withdrawn: e.status === "withdrawn",
                    startDate: e.startDate,
                    endDate: e.endDate,
                    returning: returning.has(e.studentId),
                  },
                ]
              : [];
          }),
          grades: [...db.grades].sort(
            (a, b) =>
              (stageOrder.get(a.stageId) ?? 0) -
                (stageOrder.get(b.stageId) ?? 0) || a.order - b.order,
          ),
          sections: [...sections.values()].filter((s) => s.archivedAt === null)
            .length,
        });
      }),

    activity: ({ branchId }) =>
      k.run(() => {
        const { grants } = k.actor();
        const oversight = accessFilter(grants, "view", "oversight");
        const kind = isEmpty(oversight) ? "all" : "oversight";
        const f =
          kind === "all" ? accessFilter(grants, "view", "audit_log") : oversight;
        if (isEmpty(f)) throw forbidden();
        const db = k.db();
        const items = db.auditLogs
          .filter(
            (l) =>
              (kind === "all" || OVERSIGHT_ACTIONS.includes(l.action)) &&
              (f.all || allows(f, { branchId: l.branchId })) &&
              (branchId === null || l.branchId === branchId),
          )
          .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
          .slice(0, HOME_ACTIVITY)
          .map(({ id, at, action, entityType, entityId, reason, actorId }) => ({
            id,
            at,
            action,
            entityType,
            entityId,
            reason,
            actorName: db.users.find((u) => u.id === actorId)?.fullName ?? "",
          }));
        return { kind, items };
      }),
  };
}
