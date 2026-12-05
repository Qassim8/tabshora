import { beforeEach, describe, expect, it } from "vitest";
import type { Id, UpdateStudentIdentityInput } from "@/shared/schemas";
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

const rowOf = (studentId: Id) => {
  const row = db.studentIdentity.find((r) => r.studentId === studentId);
  if (!row) throw new Error("seed: no identity row");
  return row;
};
const branchOf = (studentId: Id) =>
  db.enrollments.find((e) => e.studentId === studentId && e.status === "active")
    ?.branchId ?? null;

const input = (
  over: Partial<UpdateStudentIdentityInput> = {},
): UpdateStudentIdentityInput => ({
  nationality: "SA",
  documentType: "national_id",
  documentNumber: "1000000009",
  issueDate: "2022-01-10",
  expiryDate: null,
  issuePlace: "الرياض",
  placeOfBirth: "الرياض",
  motherFullName: "سارة أحمد الحربي",
  ...over,
});

describe("student identity data", () => {
  const sid = () => seed.scenarios.identity.complete;

  it("is returned only by getIdentity, to those holding student_identity", async () => {
    as("owner");
    expect((await svc.students.getIdentity(sid()))?.documentNumber).toBe(
      rowOf(sid()).documentNumber,
    );
    for (const who of ["teacher", "accountant"] as const) {
      as(who);
      await expectCode(svc.students.getIdentity(sid()), "forbidden");
    }
  });

  it("never travels in student or guardian reads for users without the permission", async () => {
    const row = rowOf(sid());
    const secrets = [row.documentNumber ?? "", row.motherFullName ?? ""];
    expect(secrets.every((s) => s.length > 3)).toBe(true);
    for (const who of ["teacher", "accountant"] as const) {
      as(who);
      const json: string[] = [];
      const grab = async (p: Promise<unknown>) => {
        try {
          json.push(JSON.stringify(await p));
        } catch {
          // not visible at all: also fine
        }
      };
      await grab(svc.students.get(sid()));
      await grab(
        svc.students.list({
          branchId: null,
          academicYearId: year(),
          pageSize: 200,
        }),
      );
      for (const text of json) {
        for (const secret of secrets) expect(text).not.toContain(secret);
        expect(text).not.toContain("documentNumber");
      }
    }
  });

  it("branch manager can view but not update; other branches are out of reach", async () => {
    const branch = branchOf(sid());
    const manager = db.userRoles.filter(
      (r) => r.userId === seed.users.branchManager,
    );
    as("branchManager");
    const inScope = manager.some((r) => r.scopeId === branch);
    if (inScope) {
      expect(await svc.students.getIdentity(sid())).not.toBeNull();
      await expectCode(
        svc.students.updateIdentity(sid(), input()),
        "forbidden",
      );
    } else {
      await expectCode(svc.students.getIdentity(sid()), "forbidden");
    }
    as("studentAffairs"); // Jeddah only
    const elsewhere = db.students.find(
      (s) => branchOf(s.id) !== seed.scenarios.branches.jeddah,
    );
    if (!elsewhere) throw new Error("seed");
    await expectCode(svc.students.getIdentity(elsewhere.id), "forbidden");
  });

  it("rejects a wrong Saudi number and stores the normalised one", async () => {
    as("owner");
    await expectCode(
      svc.students.updateIdentity(
        sid(),
        input({ documentNumber: "3000000009" }),
      ),
      "validation",
    );
    await expectCode(
      svc.students.updateIdentity(sid(), input({ documentNumber: "123" })),
      "validation",
    );
    const saved = await svc.students.updateIdentity(
      sid(),
      input({ documentNumber: "١٠٠٠ ٠٠٠٠ ٠٩" }),
    );
    expect(saved.documentNumber).toBe("1000000009");
  });

  it("applies the holder's country rules to other nationalities", async () => {
    as("owner");
    // A Sudanese passport follows the generic rule, not the Saudi one.
    const saved = await svc.students.updateIdentity(
      sid(),
      input({
        nationality: "SD",
        documentType: "passport",
        documentNumber: "p123456",
      }),
    );
    expect(saved.documentNumber).toBe("P123456");
  });

  it("audits that identity changed without storing the values", async () => {
    as("owner");
    const before = db.auditLogs.length;
    await svc.students.updateIdentity(
      sid(),
      input({ documentNumber: "1000000009", motherFullName: "اسم جديد للأم" }),
    );
    const added = db.auditLogs.slice(before);
    expect(added.map((l) => l.action)).toEqual(["student.identity.update"]);
    const text = JSON.stringify(added);
    expect(text).not.toContain("1000000009");
    expect(text).not.toContain("اسم جديد للأم");
    expect(text).toContain("motherFullName");
  });

  it("warns about a document held by another student, within the caller's scope", async () => {
    as("owner");
    const a = rowOf(sid());
    const other = db.students.find(
      (s) => s.id !== sid() && !db.studentIdentity.some((r) => r.studentId === s.id),
    );
    if (!other || !a.documentNumber || !a.documentType)
      throw new Error("seed");
    const doc = {
      nationality: a.nationality,
      documentType: a.documentType,
      documentNumber: a.documentNumber,
    };
    const found = await svc.students.checkDocumentDuplicate({
      ...doc,
      excludeStudentId: other.id,
    });
    expect(found.matches.map((m) => m.id)).toEqual([sid()]);
    // The same student does not match themselves.
    const self = await svc.students.checkDocumentDuplicate({
      ...doc,
      excludeStudentId: sid(),
    });
    expect(self.matches).toEqual([]);
    // Spacing and Arabic digits do not hide a duplicate.
    const loose = await svc.students.checkDocumentDuplicate({
      ...doc,
      documentNumber: ` ${a.documentNumber.toLowerCase()} `,
    });
    expect(loose.matches).toHaveLength(1);
  });

  it("only counts duplicates held outside the caller's branch", async () => {
    const a = db.studentIdentity.find(
      (r) =>
        r.documentNumber !== null &&
        branchOf(r.studentId) === seed.scenarios.branches.riyadh,
    );
    if (!a) throw new Error("seed: no Riyadh identity row");
    as("studentAffairs"); // Jeddah only
    const res = await svc.students.checkDocumentDuplicate({
      nationality: a.nationality,
      documentType: a.documentType,
      documentNumber: a.documentNumber,
    });
    expect(res.matches).toEqual([]);
    expect(res.hiddenCount).toBeGreaterThanOrEqual(1);
  });

  it("registers a student with identity only for those who may update it", async () => {
    as("owner");
    const section = db.sections.find(
      (s) =>
        s.academicYearId === year() &&
        s.archivedAt === null &&
        s.gender !== "boys",
    );
    if (!section) throw new Error("seed");
    const st = await svc.students.register({
      student: {
        firstName: "ليان",
        fatherName: "محمد",
        grandfatherName: null,
        familyName: "الحربي",
        gender: "female",
        birthDate: "2020-03-14",
        phone: null,
        photoAttachmentId: null,
        notes: null,
      },
      guardians: [
        {
          guardian: {
            mode: "new",
            confirmDuplicatePhone: false,
            data: {
              fullName: "محمد سعد الحربي",
              phone: "0509990001",
              altPhone: null,
              email: null,
              address: null,
              preferredContact: "whatsapp",
            },
          },
          relation: "father",
          isPayer: true,
          isPrimaryContact: false,
        },
      ],
      placement: {
        academicYearId: year(),
        sectionId: section.id,
        startDate: "2026-09-01",
      },
      identity: input(),
    });
    expect(rowOf(st.id).documentNumber).toBe("1000000009");
  });
});

describe("guardian identity data", () => {
  const gid = () => seed.scenarios.guardianWithThreeChildren;

  it("is saved by those who may update identity and hidden from everyone else", async () => {
    as("owner");
    await svc.guardians.update(gid(), {
      nationality: "SA",
      documentType: "national_id",
      documentNumber: "1000000009",
    });
    const owner = await svc.guardians.get(gid());
    expect(owner.guardian.documentNumber).toBe("1000000009");

    as("accountant");
    const json: string[] = [];
    for (const p of [svc.guardians.get(gid()), svc.guardians.list({})]) {
      try {
        json.push(JSON.stringify(await p));
      } catch {
        // no access at all: fine
      }
    }
    for (const text of json) {
      expect(text).not.toContain("1000000009");
      expect(text).not.toContain("documentNumber");
    }
  });

  it("cannot be written without student_identity:update", async () => {
    as("accountant");
    await expect(
      svc.guardians.update(gid(), { documentNumber: "1000000009" }),
    ).rejects.toBeInstanceOf(AppError);
    expect(
      db.guardians.find((g) => g.id === gid())?.documentNumber,
    ).toBeUndefined();
  });

  it("keeps the number out of the audit log", async () => {
    as("owner");
    const before = db.auditLogs.length;
    await svc.guardians.update(gid(), {
      nationality: "SA",
      documentType: "national_id",
      documentNumber: "1000000009",
    });
    const text = JSON.stringify(db.auditLogs.slice(before));
    expect(text).not.toContain("1000000009");
    expect(text).toContain("guardian.identity.update");
  });

  it("rejects a malformed guardian ID", async () => {
    as("owner");
    await expectCode(
      svc.guardians.update(gid(), {
        nationality: "SA",
        documentType: "national_id",
        documentNumber: "55",
      }),
      "validation",
    );
  });
});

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
