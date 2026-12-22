/**
 * The identity completeness report and its export (§13.3). Runs on the mock
 * and on the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Id, StudentIdentity } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { SEED_NOW } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

describe.each(parityTargets)("identity (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const seed = () => h.seed;
  const db = () => h.seed.db;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const year = () => seed().scenarios.currentYear;
  const expectCode = async (p: Promise<unknown>, code: AppError["code"]) => {
    const err = await p.then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(code);
  };
  const branchOf = (studentId: Id) =>
    db().enrollments.find((e) => e.studentId === studentId && e.status === "active")?.branchId ?? null;

describe("identity completeness report", () => {
  const report = (over: Record<string, unknown> = {}) =>
    svc().students.identityReport({
      branchId: null,
      academicYearId: year(),
      pageSize: 200,
      ...over,
    });

  it("is only for student_identity:view, and shows only students in scope", async () => {
    await h.as("owner");
    const all = await report();
    expect(all.rows.total).toBeGreaterThan(0);
    await h.as("teacher");
    await expectCode(report(), "forbidden");
    await h.as("accountant");
    await expectCode(report(), "forbidden");
    await h.as("studentAffairs"); // Jeddah only
    const mine = await report();
    expect(mine.rows.items.length).toBeGreaterThan(0);
    expect(
      mine.rows.items.every((r) => r.branchId === seed().scenarios.branches.jeddah),
    ).toBe(true);
    expect(mine.rows.total).toBeLessThan(all.rows.total);
  });

  it("counts filled fields per student and per section", async () => {
    await h.as("owner");
    const data = await report();
    for (const r of data.rows.items) {
      const filled = Object.values(r.fields).filter(Boolean).length;
      expect(r.filled).toBe(filled);
      expect(r.total).toBe(8);
    }
    const empty = data.rows.items.find(
      (r) => r.studentId === seed().scenarios.identity.empty,
    );
    expect(empty?.filled).toBe(0);
    const complete = data.rows.items.find(
      (r) => r.studentId === seed().scenarios.identity.complete,
    );
    expect(complete?.filled).toBe(8);
    for (const s of data.sections) {
      const inSection = data.rows.items.filter((r) => r.sectionId === s.sectionId);
      const filled = inSection.reduce((n, r) => n + r.filled, 0);
      expect(s.students).toBe(inSection.length);
      expect(s.percent).toBe(Math.round((filled / (inSection.length * 8)) * 100));
    }
  });

  it("filters by a missing field and lists the incomplete students in order", async () => {
    await h.as("owner");
    const data = await report({ missing: "motherFullName" });
    expect(data.rows.items.length).toBeGreaterThan(0);
    expect(data.rows.items.every((r) => !r.fields.motherFullName)).toBe(true);
    const ids = new Set(data.incompleteIds);
    expect(data.rows.items.every((r) => ids.has(r.studentId))).toBe(true);
    // The alert counts ignore that filter.
    const whole = await report();
    expect(data.alerts).toEqual(whole.alerts);
  });

  it("flags expired and soon-to-expire documents on the student's own branch date", async () => {
    await h.as("owner");
    const data = await report();
    const byId = new Map(data.rows.items.map((r) => [r.studentId, r]));
    expect(byId.get(seed().scenarios.identity.expired)?.expiry).toBe("expired");
    expect(byId.get(seed().scenarios.identity.expiring)?.expiry).toBe("expiring");
    expect(data.alerts.expired).toBeGreaterThanOrEqual(1);
    expect(data.alerts.expiring).toBeGreaterThanOrEqual(1);
    const only = await report({ alerts: "expired" });
    expect(only.rows.items.every((r) => r.expiry === "expired")).toBe(true);
  });

  it("uses the branch's time zone for 'today' (a document ending today is still valid)", async () => {
    await h.as("owner");
    const studentId = seed().scenarios.identity.complete;
    const [row] = await h.probe.rows<StudentIdentity>("studentIdentity", { studentId });
    if (!row) throw new Error("seed");
    const branch = branchOf(studentId);
    const zone =
      db().branches.find((b) => b.id === branch)?.timezone ?? db().school.timezone;
    const local = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(
      new Date(SEED_NOW),
    );
    const { nationality, documentType, documentNumber, issueDate, issuePlace, placeOfBirth, motherFullName } = row;
    await svc().students.updateIdentity(studentId, {
      nationality,
      documentType,
      documentNumber,
      issueDate,
      expiryDate: local,
      issuePlace,
      placeOfBirth,
      motherFullName,
    });
    const data = await report();
    const r = data.rows.items.find((x) => x.studentId === row.studentId);
    expect(r?.expiry).toBe("expiring");
    expect(r?.daysLeft).toBe(0);
  });
});

describe("identity export", () => {
  const filters = () => ({ branchId: null, academicYearId: year() });

  it("needs student_identity:export (view alone is not enough)", async () => {
    await h.as("branchManager"); // may view, not export
    await expectCode(svc().students.exportIdentity(filters()), "forbidden");
    await h.as("teacher");
    await expectCode(svc().students.exportIdentity(filters()), "forbidden");
  });

  it("returns the full data of the filtered students and writes an audit entry without values", async () => {
    await h.as("owner");
    const before = (await h.probe.rows("auditLogs")).length;
    const rows = await svc().students.exportIdentity({
      ...filters(),
      missing: "photo",
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => !r.hasPhoto)).toBe(true);
    const added = (await h.probe.rows<{ action: string }>("auditLogs")).slice(before);
    expect(added).toHaveLength(1);
    expect(added[0]?.action).toBe("student.identity.export");
    const text = JSON.stringify(added);
    expect(text).toContain(`"count":${rows.length}`);
    for (const r of rows) {
      if (r.documentNumber) expect(text).not.toContain(r.documentNumber);
    }
  });

  it("is limited to the caller's scope", async () => {
    await h.as("studentAffairs"); // Jeddah
    const rows = await svc().students.exportIdentity(filters());
    const jed = db().branches.find((b) => b.id === seed().scenarios.branches.jeddah);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.branchName === jed?.name)).toBe(true);
  });
});
});
