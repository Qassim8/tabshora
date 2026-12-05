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

const targetOf = (e: Pick<Enrollment, "branchId" | "sectionId">): ScopeTarget => ({
  branchId: e.branchId,
  sectionId: e.sectionId,
});

export function mockEnrollments(k: Kernel): EnrollmentsRepository {
  /** `fees:cancel` in the branch, with the fees module on. */
  const canCancelIn = (branchId: Id) =>
    isModuleEnabled(k.db().school.enabledModules, "fees") &&
    can(k.actor().grants, "cancel", "fees", { branchId });

  /** Cancelling charges needs the module and the permission, else refused. */
  const requireCancel = (ids: readonly Id[] | undefined, branchId: Id) => {
    if (!ids || ids.length === 0) return;
    k.requireModule("fees");
    if (!canCancelIn(branchId))
      throw forbidden("ليست لديك صلاحية إلغاء الأقساط");
  };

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
          canCancel: canCancelIn(enr.branchId),
          targetBranchId: params.kind === "transfer" ? params.targetBranchId : null,
        });
      }),

    transfer: (studentId, academicYearId, input) =>
      k.run(() => {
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
        requireCancel(input.cancelChargeIds, old.branchId);
        return k.transaction(
          () =>
            transferStudent(
              k.opContext(old.branchId),
              studentId,
              academicYearId,
              input,
              { canCancel: canCancelIn(old.branchId) },
            ).opened,
        );
      }).then((opened) => {
        if (!opened) throw new Error("لم يُفتح قيد جديد");
        return opened;
      }),

    withdraw: (studentId, academicYearId, input) =>
      k.run(() => {
        const db = k.db();
        const enr = openEnrollment(db, studentId, academicYearId);
        k.require("update", "enrollments", targetOf(enr));
        k.require("update", "students", targetOf(enr));
        requireCancel(input.cancelChargeIds, enr.branchId);
        return k.transaction(
          () =>
            withdrawStudent(
              k.opContext(enr.branchId),
              studentId,
              academicYearId,
              input,
              { canCancel: canCancelIn(enr.branchId) },
            ).closed,
        );
      }),

    reenroll: (studentId, input) =>
      k.run(() => {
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
