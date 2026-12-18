/** Joins the mock "server" performs to build read models. */
import type {
  AccountStanding,
  EmployeeListItem,
  Id,
  IsoDate,
  SectionListItem,
  StudentListItem,
} from "@/shared/schemas";
import { familyStanding } from "@/shared/finance";
import type { MockDb } from "@/mocks/types";
import { latestEnrollment } from "@/mocks/ops/queries";
import { familySummaries } from "@/mocks/ops/family";

export function sectionLabel(
  db: MockDb,
  sectionId: Id | null | undefined,
): string | null {
  const s = db.sections.find((x) => x.id === sectionId);
  if (!s) return null;
  const g = db.grades.find((x) => x.id === s.gradeId);
  return g ? `${g.name} - ${s.name}` : s.name;
}

/**
 * Payment status per family for a year (DEC-024), computed once per request.
 * Every child shows its payer's family status.
 */
export function familyStandings(
  db: MockDb,
  asOf: IsoDate,
  academicYearId?: Id,
): Map<Id, AccountStanding> {
  const out = new Map<Id, AccountStanding>();
  for (const f of db.familyAccounts)
    out.set(
      f.id,
      familyStanding(familySummaries(db, f.id, asOf, academicYearId)),
    );
  return out;
}

export function standingsByStudent(
  db: MockDb,
  asOf: IsoDate,
  academicYearId?: Id,
): Map<Id, AccountStanding> {
  const byFamily = familyStandings(db, asOf, academicYearId);
  const familyOfGuardian = new Map(
    db.familyAccounts.map((f) => [f.guardianId, f.id]),
  );
  const out = new Map<Id, AccountStanding>();
  for (const l of db.studentGuardians) {
    if (!l.isPayer) continue;
    const fid = familyOfGuardian.get(l.guardianId);
    out.set(l.studentId, (fid && byFamily.get(fid)) || "none");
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
  asOf: IsoDate,
): StudentListItem[] {
  const standings = standingsByStudent(db, asOf, academicYearId);
  const rates = attendanceRates(db, academicYearId);
  const items: StudentListItem[] = [];
  for (const st of db.students) {
    const enr = latestEnrollment(db, st.id, academicYearId);
    if (!enr) continue;
    const section = db.sections.find((s) => s.id === enr.sectionId);
    const grade = db.grades.find((g) => g.id === section?.gradeId);
    // The list shows who pays; falls back to the contact, then any guardian.
    const links = db.studentGuardians.filter((g) => g.studentId === st.id);
    const link =
      links.find((g) => g.isPayer) ??
      links.find((g) => g.isPrimaryContact) ??
      links[0];
    const guardian = db.guardians.find((g) => g.id === link?.guardianId);
    const standing: AccountStanding = standings.get(st.id) ?? "none";
    const payerId = links.find((g) => g.isPayer)?.guardianId;
    const family = payerId
      ? db.familyAccounts.find((f) => f.guardianId === payerId)
      : undefined;
    items.push({
      id: st.id,
      studentNumber: st.studentNumber,
      fullName: st.fullName,
      photoAttachmentId: st.photoAttachmentId,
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
      familyAccountId: family?.id ?? null,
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
