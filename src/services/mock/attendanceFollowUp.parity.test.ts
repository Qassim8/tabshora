/** Following up absences, one student's year and a section's month (DEC-052), on the mock and the real server. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import { attendanceDaysOf, followUpFrom, sheetVersion, totalOf } from "@/shared/attendance";
import {
  DEFAULT_ATTENDANCE_POLICY,
  type AttendanceStatus,
  type AuditLog,
  type IsoDate,
} from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

const newKey = () => crypto.randomUUID();
const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof AppError ? e.code : e),
  );
/** Three days the seed left unrecorded, before its own. */
const DAYS: IsoDate[] = ["2026-11-09", "2026-11-10", "2026-11-11"];

describe.each(parityTargets)("following up attendance (%s)", (_kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("branchManager");
  });
  afterEach(() => h.close());

  const api = () => h.services.attendance;
  const year = () => h.seed.db.academicYears.find((y) => y.isCurrent)!;
  const scoped = () => ({ branchId: null, academicYearId: year().id });
  const own = () => h.seed.db.userRoles.find((r) => r.userId === h.seed.users.teacher)!.scopeId!;
  const record = async (date: IsoDate, status: AttendanceStatus, note: string | null = null) => {
    const sheet = await api().getSheet(own(), date);
    await api().save(
      {
        sectionId: own(),
        date,
        version: sheetVersion(sheet.session),
        editReason: null,
        records: sheet.rows.map((r, i) => ({
          enrollmentId: r.enrollmentId,
          status: i === 0 ? status : "present",
          note: i === 0 ? note : null,
        })),
      },
      newKey(),
    );
    return sheet.rows[0]!.studentId;
  };

  it("lists a student once the limit is reached, until the guardian is told", async () => {
    let studentId = "";
    for (const d of DAYS) studentId = await record(d, "absent");
    const before = await api().followUp(scoped());
    expect(before).toMatchObject({
      today: SEED_TODAY,
      from: followUpFrom(SEED_TODAY, 30),
      policy: DEFAULT_ATTENDANCE_POLICY,
    });
    expect(before.rows.every((r) => r.counts.absent >= 3)).toBe(true);
    const row = before.rows.find((r) => r.studentId === studentId)!;
    const link = h.seed.db.studentGuardians.find((l) => l.studentId === studentId && l.isPrimaryContact)!;
    const guardian = h.seed.db.guardians.find((g) => g.id === link.guardianId)!;
    expect(row).toMatchObject({
      sectionId: own(),
      guardian: { fullName: guardian.fullName, phone: guardian.phone },
      lastNoticeAt: null,
      notified: false,
      canNotify: true,
    });

    const input = { studentId, academicYearId: year().id };
    const key = newKey();
    const told = await api().recordNotice(input, key);
    expect(await api().recordNotice(input, key)).toEqual(told);
    const logs = await h.probe.rows<AuditLog>("auditLogs", { action: "attendance.notify" });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ entityId: studentId, branchId: row.branchId });
    expect(JSON.stringify(logs)).not.toContain(guardian.phone);

    const after = await api().followUp(scoped());
    expect(after.rows.find((r) => r.studentId === studentId)).toMatchObject({
      notified: true,
      lastNoticeAt: told.at,
      lastNoticeByName: h.seed.db.users.find((u) => u.id === h.seed.users.branchManager)?.fullName,
    });
    // Whoever still waits comes first.
    const flags = after.rows.map((r) => Number(r.notified));
    expect([...flags].sort()).toEqual(flags);
  });

  it("does not count an excused absence, nor one before the policy's days", async () => {
    await h.as("owner");
    await api().updatePolicy({ absenceLimit: 1, windowDays: 7 });
    const from = followUpFrom(SEED_TODAY, 7);
    const list = await api().followUp(scoped());
    const sessions = new Map(h.seed.db.attendanceSessions.map((s) => [s.id, s]));
    const expected = new Set(
      h.seed.db.attendanceRecords
        .filter((r) => r.status === "absent" && sessions.get(r.sessionId)!.date >= from)
        .map((r) => r.studentId),
    );
    const enrolled = new Set(
      h.seed.db.enrollments.filter((e) => e.academicYearId === year().id && e.status === "active").map((e) => e.studentId),
    );
    expect(list.rows.map((r) => r.studentId).sort()).toEqual([...expected].filter((id) => enrolled.has(id)).sort());
    expect(list.rows.length).toBeGreaterThan(0);
  });

  it("saves the changed settings alone, for the owner only", async () => {
    expect(await code(api().updatePolicy({ absenceLimit: 5 }))).toBe("forbidden");
    await h.as("owner");
    expect(await api().updatePolicy({ absenceLimit: 5 })).toEqual({ ...DEFAULT_ATTENDANCE_POLICY, absenceLimit: 5 });
    expect(await api().updatePolicy({ windowDays: 60 })).toMatchObject({ absenceLimit: 5, windowDays: 60 });
    expect(await code(api().updatePolicy({ absenceLimit: 0 }))).toBe("validation");
    expect((await h.services.school.getSettings()).attendancePolicy).toMatchObject({ absenceLimit: 5, windowDays: 60 });
    expect(await h.probe.rows("auditLogs", { action: "attendance.policy" })).toHaveLength(2);
  });

  it("hides the guardian from a teacher, who cannot record a notice", async () => {
    let studentId = "";
    for (const d of DAYS) studentId = await record(d, "absent");
    await h.as("teacher");
    const { rows } = await api().followUp(scoped());
    expect(rows.find((r) => r.studentId === studentId)).toMatchObject({ guardian: null, canNotify: false });
    const mine = h.seed.db.userRoles.filter((r) => r.userId === h.seed.users.teacher).map((r) => r.scopeId);
    expect(rows.every((r) => mine.includes(r.sectionId))).toBe(true);
    expect(await code(api().recordNotice({ studentId, academicYearId: year().id }, newKey()))).toBe("forbidden");
  });

  it("shows a student's days with their notes, within reach", async () => {
    const studentId = await record(DAYS[0]!, "excused", "مراجعة طبية");
    const s = await api().student({ studentId, academicYearId: year().id });
    expect(s).toMatchObject({ from: year().startDate, to: year().endDate, today: SEED_TODAY });
    expect(s.days.find((d) => d.date === DAYS[0])).toEqual({ date: DAYS[0], status: "excused", note: "مراجعة طبية" });
    expect(s.days.map((d) => d.date)).toEqual(s.days.map((d) => d.date).sort());
    expect(totalOf(s.counts)).toBe(s.days.length);

    await h.as("teacher");
    const mine = h.seed.db.userRoles.filter((r) => r.userId === h.seed.users.teacher).map((r) => r.scopeId);
    const stranger = h.seed.db.enrollments.find(
      (e) => e.academicYearId === year().id && e.status === "active" && !mine.includes(e.sectionId),
    )!;
    expect(await code(api().student({ studentId: stranger.studentId, academicYearId: year().id }))).toBe("not_found");
  });

  it("puts a section's month in one table", async () => {
    const studentId = await record(DAYS[0]!, "late");
    const r = await api().register({ sectionId: own(), month: "2026-11" });
    expect(r.days.map((d) => d.date)).toEqual(attendanceDaysOf("2026-11", year()));
    expect(r.days.find((d) => d.date === DAYS[0])?.recorded).toBe(true);
    expect(r.days.find((d) => d.date === DAYS[1])?.recorded).toBe(false);
    const row = r.students.find((s) => s.studentId === studentId)!;
    expect(row.statuses).toHaveLength(r.days.length);
    expect(row.statuses[r.days.findIndex((d) => d.date === DAYS[0])]).toBe("late");
    expect(totalOf(row.counts)).toBe(row.statuses.filter((x) => x !== null).length);
    // A month outside the year has no days and nobody in it.
    expect(await api().register({ sectionId: own(), month: "2020-01" })).toMatchObject({ days: [], students: [] });

    await h.as("teacher");
    const mine = h.seed.db.userRoles.filter((x) => x.userId === h.seed.users.teacher).map((x) => x.scopeId);
    const other = h.seed.db.sections.find((s) => s.academicYearId === year().id && !mine.includes(s.id))!;
    expect(await code(api().register({ sectionId: other.id, month: "2026-11" }))).toBe("not_found");
    await h.as("accountant");
    expect(await code(api().followUp(scoped()))).toBe("forbidden");
  });
});
