import { beforeEach, describe, expect, it } from "vitest";
import type { Id } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;
let svc: ReturnType<typeof createMockServices>;

const as = (who: keyof Seed["users"]) => {
  actor = seed.users[who];
};
const year = () => seed.scenarios.currentYear;
const expectCode = async (p: Promise<unknown>, code: AppError["code"]) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).code).toBe(code);
};

beforeEach(() => {
  seed = resetDb("all");
  db = seed.db;
  svc = createMockServices({
    getDb: () => db,
    getActorId: () => actor,
    minDelay: 0,
    maxDelay: 0,
    now: () => new Date(SEED_NOW),
  });
  as("owner");
});

const branchOf = (studentId: Id) =>
  db.enrollments.find((e) => e.studentId === studentId && e.status === "active")
    ?.branchId ?? null;

describe("student photo (attachments)", () => {
  // A 1x1 JPEG-typed data URL: the mock only checks the declared type/size.
  const dataUrl = `data:image/jpeg;base64,${"QUJD".repeat(20)}`;
  const upload = (over: Partial<{ mimeType: "image/jpeg" | "image/png" }> = {}) =>
    svc.attachments.upload({
      fileName: "p.jpg",
      mimeType: "image/jpeg",
      dataUrl,
      ...over,
    });

  it("uploads and reads back for the uploader; others cannot read an unattached file", async () => {
    as("owner");
    const { id } = await upload();
    expect((await svc.attachments.get(id)).url).toBe(dataUrl);
    as("studentAffairs");
    await expectCode(svc.attachments.get(id), "forbidden");
  });

  it("rejects other types, mismatched content and oversized files", async () => {
    as("owner");
    await expectCode(
      svc.attachments.upload({
        fileName: "x.gif",
        mimeType: "image/gif" as "image/jpeg",
        dataUrl: "data:image/gif;base64,QUJD",
      }),
      "validation",
    );
    await expectCode(upload({ mimeType: "image/png" }), "validation");
    await expectCode(
      svc.attachments.upload({
        fileName: "big.jpg",
        mimeType: "image/jpeg",
        dataUrl: `data:image/jpeg;base64,${"A".repeat(1_400_000)}`,
      }),
      "validation",
    );
  });

  it("is refused for users who cannot touch students at all", async () => {
    as("teacher");
    await expectCode(upload(), "forbidden");
  });

  it("is visible to whoever can see the student once attached", async () => {
    as("owner");
    const { id } = await upload();
    const target = db.students[0];
    if (!target) throw new Error("seed");
    await svc.students.update(target.id, {
      photoAttachmentId: id,
    });
    as("branchManager");
    const branch = branchOf(target.id);
    const manager = db.userRoles.some(
      (r) => r.userId === seed.users.branchManager && r.scopeId === branch,
    );
    if (manager) expect((await svc.attachments.get(id)).id).toBe(id);
    else await expectCode(svc.attachments.get(id), "forbidden");
  });

  it("must point at a file that exists", async () => {
    as("owner");
    const target = db.students[0];
    if (!target) throw new Error("seed");
    await expectCode(
      svc.students.update(target.id, { photoAttachmentId: crypto.randomUUID() }),
      "not_found",
    );
  });
});

describe("identity completeness report", () => {
  const report = (over: Record<string, unknown> = {}) =>
    svc.students.identityReport({
      branchId: null,
      academicYearId: year(),
      pageSize: 200,
      ...over,
    });

  it("is only for student_identity:view, and shows only students in scope", async () => {
    as("owner");
    const all = await report();
    expect(all.rows.total).toBeGreaterThan(0);
    as("teacher");
    await expectCode(report(), "forbidden");
    as("accountant");
    await expectCode(report(), "forbidden");
    as("studentAffairs"); // Jeddah only
    const mine = await report();
    expect(mine.rows.items.length).toBeGreaterThan(0);
    expect(
      mine.rows.items.every((r) => r.branchId === seed.scenarios.branches.jeddah),
    ).toBe(true);
    expect(mine.rows.total).toBeLessThan(all.rows.total);
  });

  it("counts filled fields per student and per section", async () => {
    as("owner");
    const data = await report();
    for (const r of data.rows.items) {
      const filled = Object.values(r.fields).filter(Boolean).length;
      expect(r.filled).toBe(filled);
      expect(r.total).toBe(8);
    }
    const empty = data.rows.items.find(
      (r) => r.studentId === seed.scenarios.identity.empty,
    );
    expect(empty?.filled).toBe(0);
    const complete = data.rows.items.find(
      (r) => r.studentId === seed.scenarios.identity.complete,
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
    as("owner");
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
    as("owner");
    const data = await report();
    const byId = new Map(data.rows.items.map((r) => [r.studentId, r]));
    expect(byId.get(seed.scenarios.identity.expired)?.expiry).toBe("expired");
    expect(byId.get(seed.scenarios.identity.expiring)?.expiry).toBe("expiring");
    expect(data.alerts.expired).toBeGreaterThanOrEqual(1);
    expect(data.alerts.expiring).toBeGreaterThanOrEqual(1);
    const only = await report({ alerts: "expired" });
    expect(only.rows.items.every((r) => r.expiry === "expired")).toBe(true);
  });

  it("uses the branch's time zone for 'today' (a document ending today is still valid)", async () => {
    as("owner");
    const row = db.studentIdentity.find(
      (r) => r.studentId === seed.scenarios.identity.complete,
    );
    if (!row) throw new Error("seed");
    const branch = branchOf(row.studentId);
    const zone =
      db.branches.find((b) => b.id === branch)?.timezone ?? db.school.timezone;
    const local = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(
      new Date(SEED_NOW),
    );
    row.expiryDate = local;
    const data = await report();
    const r = data.rows.items.find((x) => x.studentId === row.studentId);
    expect(r?.expiry).toBe("expiring");
    expect(r?.daysLeft).toBe(0);
  });
});

describe("identity export", () => {
  const filters = () => ({ branchId: null, academicYearId: year() });

  it("needs student_identity:export (view alone is not enough)", async () => {
    as("branchManager"); // may view, not export
    await expectCode(svc.students.exportIdentity(filters()), "forbidden");
    as("teacher");
    await expectCode(svc.students.exportIdentity(filters()), "forbidden");
  });

  it("returns the full data of the filtered students and writes an audit entry without values", async () => {
    as("owner");
    const before = db.auditLogs.length;
    const rows = await svc.students.exportIdentity({
      ...filters(),
      missing: "photo",
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => !r.hasPhoto)).toBe(true);
    const added = db.auditLogs.slice(before);
    expect(added).toHaveLength(1);
    expect(added[0]?.action).toBe("student.identity.export");
    const text = JSON.stringify(added);
    expect(text).toContain(`"count":${rows.length}`);
    for (const r of rows) {
      if (r.documentNumber) expect(text).not.toContain(r.documentNumber);
    }
  });

  it("is limited to the caller's scope", async () => {
    as("studentAffairs"); // Jeddah
    const rows = await svc.students.exportIdentity(filters());
    const jed = db.branches.find((b) => b.id === seed.scenarios.branches.jeddah);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.branchName === jed?.name)).toBe(true);
  });
});
