/**
 * The full students export (§5.4, §13.3): one pass over the data, groups the
 * caller may not see are dropped here (never sent), per-branch permissions
 * empty the cells of students outside them. Audited without values.
 */
import type {
  ExportGroup,
  Id,
  StudentExport,
} from "@/shared/schemas";
import { isModuleEnabled } from "@/shared/modules";
import { buildExportRows, exportFinanceOf, exportGroups, type ExportStudentSource } from "@/shared/studentExport";
import { effectiveTimezone, localDateTime } from "@/shared/dates";
import { writeAudit } from "@/mocks/ops/audit";
import { effectiveAllocations } from "@/mocks/ops/queries";
import { familyOfStudent, familySummaries } from "@/mocks/ops/family";
import type { StudentExportParams } from "../contracts";
import type { Kernel } from "./kernel";
import { groupBy } from "./readModels";
import { filterStudentList } from "./students";

export function buildStudentExport(
  k: Kernel,
  params: StudentExportParams,
): StudentExport {
  const f = k.access("export", "students");
  const { user, grants } = f.actor;
  const db = k.db();
  const modules = db.school.enabledModules;

  const filters =
    params.scope === "filtered"
      ? params
      : { branchId: params.branchId, academicYearId: params.academicYearId };
  const items = filterStudentList(k, f, filters);

  const { groups, allowedIn } = exportGroups(params.groups, grants, modules);
  const has = (g: ExportGroup) => groups.includes(g);

  /* indexes, built once */
  const studentById = new Map(db.students.map((s) => [s.id, s]));
  const sectionById = new Map(db.sections.map((s) => [s.id, s]));
  const gradeById = new Map(db.grades.map((g) => [g.id, g]));
  const stageById = new Map(db.stages.map((s) => [s.id, s]));
  const branchById = new Map(db.branches.map((b) => [b.id, b]));
  const guardianById = new Map(db.guardians.map((g) => [g.id, g]));
  const enrollmentById = new Map(db.enrollments.map((e) => [e.id, e]));
  const linksOf = groupBy(db.studentGuardians, (l) => l.studentId);
  const identityOf = new Map(db.studentIdentity.map((r) => [r.studentId, r]));
  const sensitiveOf = new Map(db.studentSensitive.map((r) => [r.studentId, r]));

  /* money: the year's charges of each student, per currency */
  const currencyOf = (b: Id | null) =>
    (b ? branchById.get(b)?.operatingCurrency : null) ??
    db.school.referenceCurrency;
  const onlyCurrency = currencyOf(params.branchId);
  const multiCurrency = isModuleEnabled(modules, "multi_currency");
  const chargesOf = has("finance")
    ? groupBy(
        db.charges.filter(
          (c) =>
            c.academicYearId === params.academicYearId && c.studentId !== null,
        ),
        (c) => c.studentId,
      )
    : new Map<Id | null, typeof db.charges>();
  const allocations = has("finance") ? effectiveAllocations(db) : [];

  const numberOf = new Map(
    db.familyAccounts.map((f) => [f.guardianId, f.payerNumber]),
  );

  const sources = items.flatMap((item): ExportStudentSource[] => {
    const student = studentById.get(item.id);
    if (!student) return [];
    const enr = item.enrollmentId
      ? enrollmentById.get(item.enrollmentId)
      : undefined;
    const section = item.sectionId
      ? sectionById.get(item.sectionId)
      : undefined;
    const grade = section ? gradeById.get(section.gradeId) : undefined;
    const stage = grade ? stageById.get(grade.stageId) : undefined;
    const branchId = item.branchId ?? null;
    return [
      {
        student,
        branchId,
        branchName: (branchId && branchById.get(branchId)?.name) || null,
        stageName: stage?.name ?? null,
        gradeName: grade?.name ?? null,
        sectionName: section?.name ?? null,
        enrollmentDate: enr?.startDate ?? null,
        links: (linksOf.get(student.id) ?? []).flatMap((l) => {
          const guardian = guardianById.get(l.guardianId);
          return guardian ? [{ guardian, relation: l.relation, isPayer: l.isPayer, payerNumber: numberOf.get(l.guardianId) ?? null }] : [];
        }),
        identity: identityOf.get(student.id) ?? null,
        sensitive: sensitiveOf.get(student.id) ?? null,
        finance: () => {
          const family = familyOfStudent(db, student.id);
          const charges = chargesOf.get(student.id) ?? [];
          return exportFinanceOf({
            charges,
            adjustments: db.chargeAdjustments,
            allocations,
            family: family
              ? familySummaries(db, family.id, k.today(branchId), params.academicYearId)
              : [],
            multiCurrency,
            onlyCurrency,
          });
        },
        standing: item.standing,
      },
    ];
  });
  const { students, guardians, usedCurrencies } = buildExportRows(sources, groups, allowedIn);

  const branch = params.branchId ? branchById.get(params.branchId) : undefined;
  const zone = effectiveTimezone(db.school, branch);
  const now = k.now();
  const year = db.academicYears.find((y) => y.id === params.academicYearId);

  writeAudit(k.opContext(params.branchId), {
    action: "student.export",
    entityType: "student",
    entityId: user.id,
    branchId: params.branchId,
    // What and how many, never the values (DEC-012, DEC-015).
    after: {
      groups,
      count: students.length,
      guardianRows: guardians.length,
      scope: params.scope,
      filters:
        params.scope === "filtered"
          ? {
              search: params.search ?? null,
              stageId: params.stageId ?? null,
              gradeId: params.gradeId ?? null,
              sectionId: params.sectionId ?? null,
              gender: params.gender ?? null,
              status: params.status ?? null,
              standing: params.standing ?? null,
            }
          : null,
    },
  });

  return {
    meta: {
      schoolName: db.school.name,
      branchName: branch?.name ?? null,
      yearName: year?.name ?? "",
      generatedAt: now.toISOString(),
      generatedLocal: localDateTime(zone, now),
      userName: user.fullName,
    },
    groups,
    currencies: usedCurrencies.map((code) => ({
      code,
      decimals: db.currencies.find((c) => c.code === code)?.decimals ?? 2,
    })),
    students,
    guardians,
  };
}
