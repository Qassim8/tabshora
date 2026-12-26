/**
 * The rows of the full students export (§5.4, §13.3). Pure: the mock and the
 * server hand in the students of the caller's scope with what is known about
 * each; this decides what the caller's permissions let through. A group the
 * caller lacks is never built, and a cell of a student in a branch they have
 * no permission in stays empty.
 */
import type {
  AccountStanding,
  AccountSummary,
  CurrencyCode,
  ExportFinance,
  ExportGroup,
  Gender,
  Guardian,
  GuardianExportRow,
  GuardianRelation,
  Id,
  IsoDate,
  Student,
  StudentExportRow,
  StudentIdentity,
  StudentSensitive,
} from "./schemas";
import { isModuleEnabled, visibleCurrency, type ModuleKey } from "./modules";
import { can } from "./permissions";
import { chargeTotals, type AdjustmentLike, type AllocationLike, type ChargeLike } from "./finance";

export type ExportAllowed = Record<ExportGroup, (branchId?: Id) => boolean>;

/**
 * What the caller may export. A group counts if its module is on and the
 * caller holds the permission somewhere; `allowedIn` then decides per branch.
 */
export function exportGroups(
  requested: readonly ExportGroup[],
  grants: Parameters<typeof can>[0],
  modules: readonly ModuleKey[],
): { groups: ExportGroup[]; allowedIn: ExportAllowed } {
  const on = (m: ModuleKey) => isModuleEnabled(modules, m);
  const at = (branchId?: Id) => (branchId ? { branchId } : undefined);
  const allowedIn: ExportAllowed = {
    basic: () => true,
    enrollment: () => true,
    guardians: () => can(grants, "view", "guardians"),
    identity: (b) => on("identity") && can(grants, "export", "student_identity", at(b)),
    finance: (b) => on("fees") && can(grants, "view", "fees", at(b)),
    sensitive: (b) => can(grants, "view", "student_sensitive", at(b)),
  };
  const groups = [...new Set<ExportGroup>(["basic", ...requested])].filter((g) => allowedIn[g]());
  return { groups, allowedIn };
}

/**
 * The student's own charges of the year per currency; the overdue figure is
 * the family's (it is cumulative on the family schedule, DEC-026).
 */
export function exportFinanceOf(input: {
  charges: readonly (ChargeLike & { id: Id })[];
  adjustments: readonly AdjustmentLike[];
  allocations: readonly AllocationLike[];
  family: readonly Pick<AccountSummary, "currency" | "overdueMinor">[];
  multiCurrency: boolean;
  onlyCurrency: CurrencyCode | null;
}): ExportFinance[] {
  const ids = new Set(input.charges.map((c) => c.id));
  return chargeTotals(
    input.charges,
    input.adjustments.filter((a) => ids.has(a.chargeId)),
    input.allocations.filter((a) => ids.has(a.chargeId)),
  )
    .filter((x) => visibleCurrency(input.multiCurrency, input.onlyCurrency, x.currency))
    .map((x) => ({
      currency: x.currency,
      grossMinor: x.grossMinor,
      discountMinor: x.discountMinor,
      paidMinor: x.paidMinor,
      remainingMinor: x.remainingMinor,
      overdueMinor: input.family.find((f) => f.currency === x.currency)?.overdueMinor ?? 0,
    }));
}

export type ExportStudentSource = {
  student: Student & { gender: Gender };
  /** The enrollment of the exported year. */
  branchId: Id | null;
  branchName: string | null;
  stageName: string | null;
  gradeName: string | null;
  sectionName: string | null;
  enrollmentDate: IsoDate | null;
  links: readonly { guardian: Guardian; relation: GuardianRelation; isPayer: boolean; payerNumber: string | null }[];
  identity: StudentIdentity | null;
  sensitive: StudentSensitive | null;
  /** Asked for only when finance is exported for this student. */
  finance: () => ExportFinance[];
  standing: AccountStanding | null;
};

export function buildExportRows(
  sources: readonly ExportStudentSource[],
  groups: readonly ExportGroup[],
  allowedIn: ExportAllowed,
): { students: StudentExportRow[]; guardians: GuardianExportRow[]; usedCurrencies: CurrencyCode[] } {
  const has = (g: ExportGroup) => groups.includes(g);
  const used = new Set<CurrencyCode>();
  const students: StudentExportRow[] = [];
  const guardians: GuardianExportRow[] = [];
  for (const src of sources) {
    const s = src.student;
    const branchId = src.branchId ?? undefined;
    const payerLink = src.links.find((l) => l.isPayer) ?? null;

    let finance: ExportFinance[] | null = null;
    if (has("finance") && allowedIn.finance(branchId)) {
      finance = src.finance();
      for (const x of finance) used.add(x.currency);
    }
    const identity = has("identity") && allowedIn.identity(branchId);
    const sensitive = has("sensitive") && allowedIn.sensitive(branchId);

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
      branchName: src.branchName,
      stageName: src.stageName,
      gradeName: src.gradeName,
      sectionName: src.sectionName,
      enrollmentDate: src.enrollmentDate,
      payerName: has("guardians") ? (payerLink?.guardian.fullName ?? null) : null,
      payerRelation: has("guardians") ? (payerLink?.relation ?? null) : null,
      payerPhone: has("guardians") ? (payerLink?.guardian.phone ?? null) : null,
      payerNumber: has("guardians") ? (payerLink?.payerNumber ?? null) : null,
      identity: identity
        ? {
            nationality: src.identity?.nationality ?? null,
            documentType: src.identity?.documentType ?? null,
            documentNumber: src.identity?.documentNumber ?? null,
            issueDate: src.identity?.issueDate ?? null,
            expiryDate: src.identity?.expiryDate ?? null,
            issuePlace: src.identity?.issuePlace ?? null,
            placeOfBirth: src.identity?.placeOfBirth ?? null,
            motherFullName: src.identity?.motherFullName ?? null,
          }
        : null,
      finance,
      standing: finance ? src.standing : null,
      sensitive: sensitive
        ? {
            allergies: src.sensitive?.allergies ?? null,
            chronicConditions: src.sensitive?.chronicConditions ?? null,
            medications: src.sensitive?.medications ?? null,
            pickupRestrictions:
              src.sensitive && src.sensitive.pickupRestrictions.length > 0
                ? src.sensitive.pickupRestrictions.map((p) => `${p.personName}: ${p.reason}`).join("؛ ")
                : null,
            otherNotes: src.sensitive?.otherNotes ?? null,
          }
        : null,
    });

    if (has("guardians")) {
      const guardianIdentity = allowedIn.identity(branchId);
      for (const { guardian: g, relation, isPayer } of src.links)
        guardians.push({
          studentNumber: s.studentNumber,
          studentName: s.fullName,
          guardianName: g.fullName,
          relation,
          phone: g.phone,
          isPayer,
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
  return { students, guardians, usedCurrencies: [...used].sort() };
}
