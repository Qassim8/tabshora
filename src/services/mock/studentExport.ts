/**
 * The full students export (§5.4, §13.3): one pass over the data, groups the
 * caller may not see are dropped here (never sent), per-branch permissions
 * empty the cells of students outside them. Audited without values.
 */
import type {
  ExportFinance,
  ExportGroup,
  GuardianExportRow,
  Id,
  StudentExport,
  StudentExportRow,
} from "@/shared/schemas";
import { isModuleEnabled, visibleCurrency } from "@/shared/modules";
import { can } from "@/shared/permissions";
import { chargeTotals } from "@/shared/finance";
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
  const on = (m: Parameters<typeof isModuleEnabled>[1]) =>
    isModuleEnabled(modules, m);

  const filters =
    params.scope === "filtered"
      ? params
      : { branchId: params.branchId, academicYearId: params.academicYearId };
  const items = filterStudentList(k, f, filters);

  // A group counts if the module is on and the caller holds the permission
  // somewhere; cells of students in other branches stay empty.
  const allowedIn = {
    basic: () => true,
    enrollment: () => true,
    guardians: () => can(grants, "view", "guardians"),
    identity: (b?: Id) =>
      on("identity") &&
      can(
        grants,
        "export",
        "student_identity",
        b ? { branchId: b } : undefined,
      ),
    finance: (b?: Id) =>
      on("fees") &&
      can(grants, "view", "fees", b ? { branchId: b } : undefined),
    sensitive: (b?: Id) =>
      can(grants, "view", "student_sensitive", b ? { branchId: b } : undefined),
  } satisfies Record<ExportGroup, (branchId?: Id) => boolean>;
  const groups = [...new Set<ExportGroup>(["basic", ...params.groups])].filter(
    (g) => allowedIn[g](),
  );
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
  const multi = on("multi_currency");
  const chargesOf = has("finance")
    ? groupBy(
        db.charges.filter(
          (c) =>
            c.academicYearId === params.academicYearId && c.studentId !== null,
        ),
        (c) => c.studentId,
      )
    : new Map();
  const allocations = has("finance") ? effectiveAllocations(db) : [];
  const allocationsOf = groupBy(allocations, (a) => a.chargeId);
  const adjustmentsOf = groupBy(db.chargeAdjustments, (a) => a.chargeId);
  const usedCurrencies = new Set<string>();

  const students: StudentExportRow[] = [];
  const guardians: GuardianExportRow[] = [];
  for (const item of items) {
    const s = studentById.get(item.id);
    if (!s) continue;
    const enr = item.enrollmentId
      ? enrollmentById.get(item.enrollmentId)
      : undefined;
    const section = item.sectionId
      ? sectionById.get(item.sectionId)
      : undefined;
    const grade = section ? gradeById.get(section.gradeId) : undefined;
    const stage = grade ? stageById.get(grade.stageId) : undefined;
    const branchId = item.branchId ?? undefined;
    const links = linksOf.get(s.id) ?? [];
    const payerLink = links.find((l) => l.isPayer) ?? null;
    const payer = payerLink
      ? guardianById.get(payerLink.guardianId)
      : undefined;

    let finance: ExportFinance[] | null = null;
    if (has("finance") && allowedIn.finance(branchId)) {
      const charges = chargesOf.get(s.id) ?? [];
      const ids = charges.map((c: { id: Id }) => c.id);
      // The student's share; overdue is the family's (it is cumulative on
      // the family schedule, DEC-026).
      const family = familyOfStudent(db, s.id);
      const familyOverdue = family
        ? familySummaries(
            db,
            family.id,
            k.today(branchId ?? null),
            params.academicYearId,
          )
        : [];
      finance = chargeTotals(
        charges,
        ids.flatMap((id: Id) => adjustmentsOf.get(id) ?? []),
        ids.flatMap((id: Id) => allocationsOf.get(id) ?? []),
      )
        .filter((x) => visibleCurrency(multi, onlyCurrency, x.currency))
        .map((x) => ({
          currency: x.currency,
          grossMinor: x.grossMinor,
          discountMinor: x.discountMinor,
          paidMinor: x.paidMinor,
          remainingMinor: x.remainingMinor,
          overdueMinor:
            familyOverdue.find((f) => f.currency === x.currency)
              ?.overdueMinor ?? 0,
        }));
      for (const x of finance) usedCurrencies.add(x.currency);
    }

    const identityRow =
      has("identity") && allowedIn.identity(branchId)
        ? identityOf.get(s.id)
        : undefined;
    const sensitiveRow =
      has("sensitive") && allowedIn.sensitive(branchId)
        ? sensitiveOf.get(s.id)
        : undefined;

    students.push({
      studentId: s.id,
      studentNumber: s.studentNumber,
      firstName: s.firstName,
      fatherName: s.fatherName,
      grandfatherName: s.grandfatherName,
      familyName: s.familyName,
      fullName: s.fullName,
      gender: s.gender,
      birthDate: s.birthDate,
      phone: s.phone,
      status: s.status,
      branchName: (branchId && branchById.get(branchId)?.name) || null,
      stageName: stage?.name ?? null,
      gradeName: grade?.name ?? null,
      sectionName: section?.name ?? null,
      enrollmentDate: enr?.startDate ?? null,
      payerName: has("guardians") ? (payer?.fullName ?? null) : null,
      payerRelation: has("guardians") ? (payerLink?.relation ?? null) : null,
      payerPhone: has("guardians") ? (payer?.phone ?? null) : null,
      identity:
        has("identity") && allowedIn.identity(branchId)
          ? {
              nationality: identityRow?.nationality ?? null,
              documentType: identityRow?.documentType ?? null,
              documentNumber: identityRow?.documentNumber ?? null,
              issueDate: identityRow?.issueDate ?? null,
              expiryDate: identityRow?.expiryDate ?? null,
              issuePlace: identityRow?.issuePlace ?? null,
              placeOfBirth: identityRow?.placeOfBirth ?? null,
              motherFullName: identityRow?.motherFullName ?? null,
            }
          : null,
      finance,
      standing: finance ? item.standing : null,
      sensitive:
        has("sensitive") && allowedIn.sensitive(branchId)
          ? {
              allergies: sensitiveRow?.allergies ?? null,
              chronicConditions: sensitiveRow?.chronicConditions ?? null,
              medications: sensitiveRow?.medications ?? null,
              pickupRestrictions:
                sensitiveRow && sensitiveRow.pickupRestrictions.length > 0
                  ? sensitiveRow.pickupRestrictions
                      .map((p) => `${p.personName}: ${p.reason}`)
                      .join("؛ ")
                  : null,
              otherNotes: sensitiveRow?.otherNotes ?? null,
            }
          : null,
    });

    if (has("guardians")) {
      const guardianIdentity = allowedIn.identity(branchId);
      for (const l of links) {
        const g = guardianById.get(l.guardianId);
        if (!g) continue;
        guardians.push({
          studentNumber: s.studentNumber,
          studentName: s.fullName,
          guardianName: g.fullName,
          relation: l.relation,
          phone: g.phone,
          isPayer: l.isPayer,
          identity: guardianIdentity
            ? {
                nationality: g.nationality ?? null,
                documentType: g.documentType ?? null,
                documentNumber: g.documentNumber ?? null,
              }
            : null,
        });
      }
    }
  }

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
    currencies: [...usedCurrencies].sort().map((code) => ({
      code,
      decimals: db.currencies.find((c) => c.code === code)?.decimals ?? 2,
    })),
    students,
    guardians,
  };
}
