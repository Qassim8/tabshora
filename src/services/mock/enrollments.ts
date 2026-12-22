import type { EnrollmentsRepository } from "../contracts";
import { forbidden, notFound } from "@/shared/errors";
import { isModuleEnabled } from "@/shared/modules";
import { allows, can, type ScopeTarget } from "@/shared/permissions";
import { addDays } from "@/shared/dates";
import type { Enrollment, Id } from "@/shared/schemas";
import {
  openEnrollment,
  reenrollStudent,
  settlementOf,
  transferStudent,
  withdrawStudent,
} from "@/mocks/ops/lifecycle";
import type { Kernel } from "./kernel";

const targetOf = (
  e: Pick<Enrollment, "branchId" | "sectionId">,
): ScopeTarget => ({
  branchId: e.branchId,
  sectionId: e.sectionId,
});

export function mockEnrollments(k: Kernel): EnrollmentsRepository {
  /**
   * The withdrawal waiver (waive_unpaid) needs `fees:cancel` in the branch
   * and the fees module; without it the remaining waits for the accountant.
   */
  const canWaiveIn = (branchId: Id) =>
    isModuleEnabled(k.db().school.enabledModules, "fees") &&
    can(k.actor().grants, "cancel", "fees", { branchId });

  const sectionOf = (id: Id) => {
    const section = k.db().sections.find((s) => s.id === id);
    if (!section) throw notFound("الشعبة");
    return section;
  };

  return {
    previewSettlement: (params) =>
      k.run(() => {
        k.requireModule("fees");
        const db = k.db();
        const enr = openEnrollment(db, params.studentId, params.academicYearId);
        k.require("view", "fees", targetOf(enr));
        const endDate =
          params.kind === "transfer" ? addDays(params.date, -1) : params.date;
        return settlementOf(db, enr, endDate, {
          canWaive: canWaiveIn(enr.branchId),
          targetBranchId:
            params.kind === "transfer" ? params.targetBranchId : null,
        });
      }),

    transfer: (studentId, academicYearId, input, key) =>
      k
        .write("transfer", key, { studentId, academicYearId, input }, () => {
          const db = k.db();
          const old = openEnrollment(db, studentId, academicYearId);
          const to = sectionOf(input.toSectionId);
          // Both ends: a branch-restricted user cannot move a student out of
          // (or into) a branch they do not manage.
          k.require("update", "enrollments", targetOf(old));
          k.require("update", "enrollments", {
            branchId: to.branchId,
            sectionId: to.id,
          });
          return k.transaction(
            () =>
              transferStudent(
                k.opContext(old.branchId),
                studentId,
                academicYearId,
                input,
              ).opened,
          );
        })
        .then((opened) => {
          if (!opened) throw new Error("لم يُفتح قيد جديد");
          return opened;
        }),

    withdraw: (studentId, academicYearId, input, key) =>
      k.write("withdraw", key, { studentId, academicYearId, input }, () => {
        const db = k.db();
        const enr = openEnrollment(db, studentId, academicYearId);
        k.require("update", "enrollments", targetOf(enr));
        k.require("update", "students", targetOf(enr));
        return k.transaction(
          () =>
            withdrawStudent(
              k.opContext(enr.branchId),
              studentId,
              academicYearId,
              input,
              { canWaive: canWaiveIn(enr.branchId) },
            ).closed,
        );
      }),

    reenroll: (studentId, input, key) =>
      k.write("reenroll", key, { studentId, input }, () => {
        const section = sectionOf(input.sectionId);
        const target = { branchId: section.branchId, sectionId: section.id };
        k.require("create", "enrollments", target);
        k.require("update", "students", target);
        const db = k.db();
        if (!db.students.some((s) => s.id === studentId))
          throw notFound("الطالب");
        // Only a student the caller can already see (any of their enrollments).
        const f = k.access("view", "students");
        if (
          !db.enrollments.some(
            (e) => e.studentId === studentId && allows(f, targetOf(e)),
          )
        )
          throw forbidden();
        return k.transaction(() =>
          reenrollStudent(k.opContext(section.branchId), studentId, input),
        );
      }),
  };
}
