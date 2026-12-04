/** Joins the mock "server" performs to build read models. */
import type {
  AccountStanding,
  ChargeStatus,
  EmployeeListItem,
  Id,
  IsoDate,
  SectionListItem,
  StudentListItem,
} from "@/shared/schemas";
import { accountStanding, deriveChargeStatus } from "@/shared/finance";
import type { MockDb } from "@/mocks/types";
import { effectiveAllocations, latestEnrollment } from "@/mocks/ops/queries";

export function sectionLabel(
  db: MockDb,
  sectionId: Id | null | undefined,
): string | null {
  const s = db.sections.find((x) => x.id === sectionId);
  if (!s) return null;
  const g = db.grades.find((x) => x.id === s.gradeId);
  return g ? `${g.name} - ${s.name}` : s.name;
}

/** Charge statuses per student, computed once per request. */
/** `asOf` per branch: "today" depends on the charge's branch zone (DEC-011). */
export function chargeStatusesByStudent(
  db: MockDb,
  asOf: (branchId: Id) => IsoDate,
): Map<Id, ChargeStatus[]> {
  const adjByCharge = groupBy(db.chargeAdjustments, (a) => a.chargeId);
  const allocByCharge = groupBy(effectiveAllocations(db), (a) => a.chargeId);
  const out = new Map<Id, ChargeStatus[]>();
  for (const c of db.studentCharges) {
    const status = deriveChargeStatus(
      c,
      adjByCharge.get(c.id) ?? [],
      allocByCharge.get(c.id) ?? [],
      asOf(c.branchId),
    );
    const list = out.get(c.studentId) ?? [];
    list.push(status);
    out.set(c.studentId, list);
  }
  return out;
}

/** Attendance % (present + late) per student over a year's sessions. */
export function attendanceRates(
  db: MockDb,
  academicYearId: Id,
): Map<Id, number> {
  const sessions = new Set(
    db.attendanceSessions
      .filter((s) => s.academicYearId === academicYearId)
      .map((s) => s.id),
  );
  const tally = new Map<Id, { ok: number; total: number }>();
  for (const r of db.attendanceRecords) {
    if (!sessions.has(r.sessionId)) continue;
    const t = tally.get(r.studentId) ?? { ok: 0, total: 0 };
    t.total += 1;
    if (r.status === "present" || r.status === "late") t.ok += 1;
    tally.set(r.studentId, t);
  }
  const out = new Map<Id, number>();
  for (const [id, t] of tally)
    out.set(id, Math.round((t.ok / t.total) * 1000) / 10);
  return out;
}

export function studentListItems(
  db: MockDb,
  academicYearId: Id,
  asOf: (branchId: Id) => IsoDate,
): StudentListItem[] {
  const statuses = chargeStatusesByStudent(db, asOf);
  const rates = attendanceRates(db, academicYearId);
  const items: StudentListItem[] = [];
  for (const st of db.students) {
    const enr = latestEnrollment(db, st.id, academicYearId);
    if (!enr) continue;
    const section = db.sections.find((s) => s.id === enr.sectionId);
    const grade = db.grades.find((g) => g.id === section?.gradeId);
    const link =
      db.studentGuardians.find(
        (g) => g.studentId === st.id && g.isPrimaryContact,
      ) ?? db.studentGuardians.find((g) => g.studentId === st.id);
    const guardian = db.guardians.find((g) => g.id === link?.guardianId);
    const standing: AccountStanding = accountStanding(
      statuses.get(st.id) ?? [],
    );
    items.push({
      id: st.id,
      studentNumber: st.studentNumber,
      fullName: st.fullName,
      gender: st.gender,
      birthDate: st.birthDate,
      status: st.status,
      enrollmentId: enr.id,
      branchId: enr.branchId,
      sectionId: enr.sectionId,
      sectionName: section?.name ?? null,
      gradeName: grade?.name ?? null,
      guardianName: guardian?.fullName ?? null,
      guardianPhone: guardian?.phone ?? null,
      attendanceRate: rates.get(st.id) ?? null,
      standing,
    });
  }
  return items;
}

export function sectionListItems(
  db: MockDb,
  academicYearId: Id,
): SectionListItem[] {
  return db.sections
    .filter((s) => s.academicYearId === academicYearId)
    .map((s) => {
      const grade = db.grades.find((g) => g.id === s.gradeId);
      const stage = db.stages.find((x) => x.id === grade?.stageId);
      const branch = db.branches.find((b) => b.id === s.branchId);
      const homeroom = db.employees.find((e) => e.id === s.homeroomEmployeeId);
      return {
        ...s,
        gradeName: grade?.name ?? "",
        stageName: stage?.name ?? "",
        stageOrder: stage?.order ?? 0,
        gradeOrder: grade?.order ?? 0,
        branchName: branch?.name ?? "",
        homeroomName: homeroom?.fullName ?? null,
        activeCount: db.enrollments.filter(
          (e) => e.sectionId === s.id && e.status === "active",
        ).length,
      };
    });
}

export function employeeListItems(
  db: MockDb,
  academicYearId: Id,
): EmployeeListItem[] {
  return db.employees.map((e) => ({
    ...e,
    branchName: db.branches.find((b) => b.id === e.branchId)?.name ?? "",
    sections: db.teacherAssignments
      .filter(
        (t) => t.employeeId === e.id && t.academicYearId === academicYearId,
      )
      .map((t) => ({
        id: t.sectionId,
        name: sectionLabel(db, t.sectionId) ?? "",
      })),
  }));
}

export function groupBy<T, K>(
  rows: readonly T[],
  key: (r: T) => K,
): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}
