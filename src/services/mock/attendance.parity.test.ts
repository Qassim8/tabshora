/** Daily attendance (DEC-051) on the mock and on the real server. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import {
  ATTENDANCE_CHANGED,
  ATTENDANCE_REASON,
  absentOf,
  attendanceRate,
  sheetVersion,
  totalOf,
} from "@/shared/attendance";
import type {
  AttendanceSheet,
  AttendanceStatus,
  AuditLog,
  SaveAttendanceInput,
} from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

const newKey = () => crypto.randomUUID();
const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof AppError ? [e.code, e.message] : e),
  );
const code = async (p: Promise<unknown>) => {
  const f = await failure(p);
  return Array.isArray(f) ? (f[0] as string) : f;
};
/** A Saturday the seed left unrecorded, and a Thursday it recorded (its today is a Friday). */
const FREE = "2026-11-28";
const TAKEN = "2026-12-03";

describe.each(parityTargets)("attendance (%s)", (_kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("branchManager");
  });
  afterEach(() => h.close());

  const api = () => h.services.attendance;
  const ryd = () => h.seed.scenarios.branches.riyadh;
  const yearId = () => h.seed.db.academicYears.find((y) => y.isCurrent)!.id;
  /** A section the teacher has, and one they do not, both in Riyadh. */
  const own = () =>
    h.seed.db.userRoles.find((r) => r.userId === h.seed.users.teacher)!.scopeId!;
  const scoped = () => ({ branchId: null, academicYearId: yearId() });
  const day = (date?: string) => api().day({ ...scoped(), ...(date ? { date } : {}) });
  const input = (
    sheet: AttendanceSheet,
    statuses: AttendanceStatus[] = [],
    over: Partial<SaveAttendanceInput> = {},
  ): SaveAttendanceInput => ({
    sectionId: sheet.sectionId,
    date: sheet.date,
    version: sheetVersion(sheet.session),
    records: sheet.rows.map((r, i) => ({
      enrollmentId: r.enrollmentId,
      status: statuses[i] ?? "present",
      note: null,
    })),
    editReason: null,
    ...over,
  });

  it("opens on the last school day and adds up its sections", async () => {
    const d = await day();
    expect(d).toMatchObject({ date: TAKEN, today: SEED_TODAY, problem: null });
    expect(d.sections.length).toBeGreaterThan(1);
    expect(d.sections.every((s) => s.branchId === ryd())).toBe(true);
    for (const s of d.sections)
      // Fewer when someone was registered afterwards with an earlier start date.
      if (s.counts) expect(totalOf(s.counts)).toBeLessThanOrEqual(s.students);
    expect(d.rate).toBe(attendanceRate(d.counts));
    expect(totalOf(d.counts)).toBeGreaterThan(0);
  });

  it("records a section once, and the day shows who did", async () => {
    const sheet = await api().getSheet(own(), FREE);
    expect(sheet).toMatchObject({ session: null, canSave: true, problem: null });
    expect(sheet.rows.length).toBeGreaterThan(3);
    const saved = await api().save(input(sheet, ["absent", "late", "excused"]), newKey());
    expect(saved).toMatchObject({ sectionId: own(), date: FREE, updatedAt: null });

    const row = (await day(FREE)).sections.find((s) => s.sectionId === own());
    expect(row?.counts).toEqual({
      absent: 1,
      late: 1,
      excused: 1,
      present: sheet.rows.length - 3,
    });
    expect(row?.session?.takenByName).toBe(
      h.seed.db.users.find((u) => u.id === h.seed.users.branchManager)?.fullName,
    );
    const again = await api().getSheet(own(), FREE);
    expect(again.rows.map((r) => r.status).slice(0, 4)).toEqual(["absent", "late", "excused", "present"]);
    // Opened before it was recorded: told, not written over.
    expect(await failure(api().save(input(sheet), newKey()))).toEqual(["conflict", ATTENDANCE_CHANGED]);
  });

  it("wants a reason to correct an earlier day, and logs what changed without the notes", async () => {
    const sheet = await api().getSheet(own(), FREE);
    const first = input(sheet, ["absent"]);
    first.records[0]!.note = "مراجعة طبية";
    await api().save(first, newKey());
    const open = await api().getSheet(own(), FREE);
    expect(open.rows[0]?.note).toBe("مراجعة طبية");
    expect(await failure(api().save(input(open), newKey()))).toEqual(["validation", ATTENDANCE_REASON]);
    await api().save(input(open, [], { editReason: "حضر متأخراً وسُجّل غائباً" }), newKey());

    const logs = await h.probe.rows<AuditLog>("auditLogs", { entityType: "attendance_session" });
    expect(logs.map((l) => l.action)).toEqual(["attendance.create", "attendance.update"]);
    expect(logs[1]).toMatchObject({
      branchId: ryd(),
      reason: "حضر متأخراً وسُجّل غائباً",
      after: { changes: [{ studentId: sheet.rows[0]?.studentId, from: "absent", to: "present" }] },
    });
    expect(JSON.stringify(logs)).not.toContain("مراجعة طبية");
    const after = await api().getSheet(own(), FREE);
    expect(after.session?.updatedByName).toBeTruthy();
    expect(after.rows[0]).toMatchObject({ status: "present", note: null });
  });

  it("repeats a key without writing twice", async () => {
    const sheet = await api().getSheet(own(), FREE);
    const key = newKey();
    const a = await api().save(input(sheet), key);
    expect(await api().save(input(sheet), key)).toEqual(a);
    expect(await h.probe.rows("attendanceSessions", { sectionId: own(), date: FREE })).toHaveLength(1);
  });

  it("refuses the future, Friday, another section's student and an incomplete sheet", async () => {
    const sheet = await api().getSheet(own(), FREE);
    expect((await api().getSheet(own(), "2026-12-05")).canSave).toBe(false);
    expect(await code(api().save(input(sheet, [], { date: "2026-12-05" }), newKey()))).toBe("validation");
    expect(await code(api().save(input(sheet, [], { date: SEED_TODAY }), newKey()))).toBe("validation");
    const whole = input(sheet);
    expect(await code(api().save({ ...whole, records: whole.records.slice(1) }, newKey()))).toBe("validation");
    const stranger = h.seed.db.enrollments.find((e) => e.sectionId !== own() && e.status === "active")!;
    expect(
      await code(
        api().save(
          { ...whole, records: [...whole.records, { enrollmentId: stranger.id, status: "present", note: null }] },
          newKey(),
        ),
      ),
    ).toBe("validation");
    expect(await h.probe.rows("attendanceSessions", { date: FREE })).toHaveLength(0);
  });

  it("lists who was away most, with the recorded days", async () => {
    const range = { from: "2026-11-15", to: SEED_TODAY };
    const r = await api().absences({ ...scoped(), ...range });
    expect(r.days.map((d) => d.date)).toContain(TAKEN);
    expect([...r.days].sort((a, b) => a.date.localeCompare(b.date))).toEqual(r.days);
    const away = r.students.map((s) => absentOf(s.counts));
    expect([...away].sort((a, b) => b - a)).toEqual(away);
    expect(r.students.every((s) => s.branchId === ryd() && absentOf(s.counts) + s.counts.late > 0)).toBe(true);
    expect(r.students.reduce((n, s) => n + absentOf(s.counts), 0)).toBe(absentOf(r.counts));
    // The same period, student by student, from the seed's own rows.
    const sessions = new Map(h.seed.db.attendanceSessions.map((s) => [s.id, s]));
    for (const s of r.students.slice(0, 5)) {
      const mine = h.seed.db.attendanceRecords.filter((x) => x.studentId === s.studentId);
      expect(s.counts.absent).toBe(mine.filter((x) => x.status === "absent").length);
      const dates = mine
        .filter((x) => x.status === "absent" || x.status === "excused")
        .map((x) => sessions.get(x.sessionId)!.date)
        .sort();
      expect(s.lastAbsence).toBe(dates.at(-1) ?? null);
    }
    expect(await code(api().absences({ ...scoped(), from: SEED_TODAY, to: "2026-11-15" }))).toBe("validation");
  });

  it("shows a teacher their own sections alone", async () => {
    await h.as("teacher");
    const mine = h.seed.db.userRoles
      .filter((r) => r.userId === h.seed.users.teacher)
      .map((r) => r.scopeId);
    const d = await day(TAKEN);
    expect(d.sections.map((s) => s.sectionId).sort()).toEqual([...mine].sort());
    const other = h.seed.db.sections.find((s) => s.branchId === ryd() && s.academicYearId === yearId() && !mine.includes(s.id))!;
    expect(await code(api().getSheet(other.id, FREE))).toBe("not_found");
    const sheet = await api().getSheet(own(), FREE);
    await api().save(input(sheet), newKey());
    expect((await day(FREE)).sections.find((s) => s.sectionId === own())?.session).not.toBeNull();
  });

  it("is for those who may: a reader cannot record, the accountant has none", async () => {
    await h.as("accountant");
    expect(await code(day())).toBe("forbidden");
    expect(await code(api().getSheet(own(), TAKEN))).toBe("forbidden");
    await h.arrange.grantToRole("accountant", "attendance", ["view"]);
    await h.as("accountant");
    expect((await day(FREE)).sections.every((s) => !s.canSave)).toBe(true);
    const sheet = await api().getSheet(own(), FREE);
    expect(sheet.canSave).toBe(false);
    expect(await code(api().save(input(sheet), newKey()))).toBe("forbidden");
  });

  it("is refused while the module is off", async () => {
    const off = await make({ modules: ["core", "fees", "cash"] });
    try {
      await off.as("owner");
      expect(await code(off.services.attendance.day(scoped()))).toBe("module_disabled");
    } finally {
      await off.close();
    }
  });
});
