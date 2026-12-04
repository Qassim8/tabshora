import type { Id, StudentDetail } from "@/shared/schemas";
import { forbidden, notFound } from "@/shared/errors";
import { allows } from "@/shared/permissions";
import { matchesSearch } from "@/shared/text";
import { registerStudent, updateStudent } from "@/mocks/ops/students";
import { activeEnrollment } from "@/mocks/ops/queries";
import type { StudentsRepository } from "../contracts";
import { byNumber, byText, page, type Kernel } from "./kernel";
import { studentListItems } from "./readModels";

export function mockStudents(k: Kernel): StudentsRepository {
  /** A student is visible if any of their enrollments falls in the caller's scope. */
  const visible = (studentId: Id, f: ReturnType<Kernel["access"]>) =>
    k
      .db()
      .enrollments.some(
        (e) =>
          e.studentId === studentId &&
          allows(f, { branchId: e.branchId, sectionId: e.sectionId }),
      );

  return {
    list: (params) =>
      k.run(() => {
        const f = k.access("view", "students");
        const rows = studentListItems(
          k.db(),
          params.academicYearId,
          (branchId) => k.today(branchId),
        ).filter(
          (s) =>
            allows(f, { branchId: s.branchId, sectionId: s.sectionId }) &&
            (params.branchId === null || s.branchId === params.branchId) &&
            (!params.sectionId || s.sectionId === params.sectionId) &&
            (!params.gradeId ||
              k.db().sections.find((x) => x.id === s.sectionId)?.gradeId ===
                params.gradeId) &&
            (!params.status || s.status === params.status) &&
            (!params.standing || s.standing === params.standing) &&
            matchesSearch(
              params.search ?? "",
              s.fullName,
              s.studentNumber,
              s.guardianPhone,
              s.guardianName,
            ),
        );
        return page(
          rows,
          { sortBy: "fullName", ...params },
          {
            fullName: byText((s) => s.fullName),
            studentNumber: byText((s) => s.studentNumber),
            grade: byText((s) => s.gradeName),
            attendanceRate: byNumber((s) => s.attendanceRate),
          },
        );
      }),

    get: (id) =>
      k.run((): StudentDetail => {
        const f = k.access("view", "students");
        const db = k.db();
        const student = db.students.find((s) => s.id === id);
        if (!student) throw notFound("الطالب");
        if (!visible(id, f)) throw forbidden();
        const links = db.studentGuardians.filter((g) => g.studentId === id);
        const guardianIds = new Set(links.map((l) => l.guardianId));
        const siblingIds = new Set(
          db.studentGuardians
            .filter((g) => guardianIds.has(g.guardianId) && g.studentId !== id)
            .map((g) => g.studentId),
        );
        return {
          student,
          enrollments: db.enrollments
            .filter((e) => e.studentId === id)
            .sort((a, b) => b.startDate.localeCompare(a.startDate)),
          guardians: links.flatMap((link) => {
            const guardian = db.guardians.find((g) => g.id === link.guardianId);
            return guardian ? [{ link, guardian }] : [];
          }),
          siblings: db.students
            .filter((s) => siblingIds.has(s.id))
            .map((s) => ({ id: s.id, fullName: s.fullName })),
        };
      }),

    register: (input) =>
      k.run(() => {
        const section = k
          .db()
          .sections.find((s) => s.id === input.placement.sectionId);
        if (!section) throw notFound("الشعبة");
        k.require("create", "students", {
          branchId: section.branchId,
          sectionId: section.id,
        });
        return registerStudent(k.opContext(section.branchId), input);
      }),

    update: (id, input) =>
      k.run(() => {
        const enr = activeEnrollment(k.db(), id);
        k.require("update", "students", {
          branchId: enr?.branchId,
          sectionId: enr?.sectionId,
        });
        return updateStudent(k.opContext(enr?.branchId ?? null), id, input);
      }),

    searchGuardians: (query) =>
      k.run(() => {
        const f = k.access("view", "guardians");
        if (query.trim().length < 2) return [];
        const db = k.db();
        // Only guardians of students the caller can reach.
        const reachable = new Set(
          db.studentGuardians
            .filter((l) => visible(l.studentId, f))
            .map((l) => l.guardianId),
        );
        return db.guardians
          .filter(
            (g) =>
              reachable.has(g.id) &&
              matchesSearch(query, g.fullName, g.phone, g.altPhone),
          )
          .slice(0, 20);
      }),
  };
}
