import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Id, ImportRowInput } from "@/shared/schemas";
import { addDays } from "@/shared/dates";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import { armFault } from "@/mocks/faults";
import { SEED_NOW, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import type { ModuleKey } from "@/shared/modules";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;
let svc: ReturnType<typeof createMockServices>;

function setup(modules: ModuleKey[] | "all" = "all") {
  seed = resetDb(modules);
  db = seed.db;
  svc = createMockServices({
    getDb: () => db,
    getActorId: () => actor,
    minDelay: 0,
    maxDelay: 0,
    now: () => new Date(SEED_NOW),
  });
  actor = seed.users.owner;
}
beforeEach(() => setup());
afterEach(() => armFault(null));

let n = 0;
/** A valid row for Riyadh (boys' section "الثالث الابتدائي - أ"). */
const row = (over: Partial<ImportRowInput> = {}): ImportRowInput => {
  n += 1;
  return {
    rowNumber: n + 1,
    firstName: "سالم",
    fatherName: "فهد",
    grandfatherName: null,
    familyName: "المستورد",
    gender: "male",
    // Unique per row, so rows are not duplicates of each other.
    birthDate: addDays("2016-01-01", n),
    phone: null,
    notes: null,
    gradeName: "الثالث الابتدائي",
    sectionName: "أ",
    startDate: null,
    guardianName: "فهد سالم المستورد",
    guardianPhone: `05${String(10_000_000 + n * 7919).slice(0, 8)}`,
    guardianRelation: "father",
    guardianAltPhone: null,
    identity: null,
    ...over,
  };
};
const scope = () => ({
  branchId: seed.scenarios.branches.riyadh,
  academicYearId: seed.scenarios.currentYear,
});
const preview = (rows: ImportRowInput[]) =>
  svc.students.importPreview({ ...scope(), rows });
const importBatch = (rows: ImportRowInput[]) =>
  svc.students.importBatch({ ...scope(), rows });
const errorsOf = (r: { issues: { level: string; message: string }[] }) =>
  r.issues.filter((i) => i.level === "error").map((i) => i.message);
const codeOf = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};
const identity = (documentNumber: string) => ({
  nationality: "SA",
  documentType: "national_id" as const,
  documentNumber,
  issueDate: null,
  expiryDate: null,
  issuePlace: null,
  placeOfBirth: null,
  motherFullName: null,
});

describe("import preview", () => {
  it("flags the same student twice in the file", async () => {
    const a = row();
    const b = { ...a, rowNumber: a.rowNumber + 100 };
    const [first, second] = await preview([a, b]);
    expect(errorsOf(first!)).toEqual([]);
    expect(errorsOf(second!).join()).toContain(`الصف ${a.rowNumber}`);
  });

  it("links an existing guardian whose phone is written differently", async () => {
    const g = db.guardians[0]!;
    // Stored as +9665…; the file has the local form with spaces.
    const local = `0${g.phone.slice(4, 6)} ${g.phone.slice(6, 9)} ${g.phone.slice(9)}`;
    const [r] = await preview([row({ guardianPhone: local })]);
    expect(r?.existingGuardian).toEqual({ id: g.id, fullName: g.fullName });
    expect(errorsOf(r!)).toEqual([]);
  });

  it("siblings in the file share one guardian", async () => {
    const a = row({ guardianPhone: "0551112233" });
    const b = row({
      guardianPhone: "+966 55 111 2233",
      firstName: "ريم",
      gender: "female",
      gradeName: "الأول الابتدائي",
      sectionName: "ب",
    });
    const [, second] = await preview([a, b]);
    expect(second?.siblingOfRow).toBe(a.rowNumber);
  });

  it("reports section problems per row: missing, gender rule", async () => {
    const [missing, wrongGender] = await preview([
      row({ sectionName: "ي" }),
      row({ gender: "female" }), // a boys' section
    ]);
    expect(errorsOf(missing!).join()).toContain("لا توجد شعبة");
    expect(errorsOf(wrongGender!)).toHaveLength(1);
  });

  it("warns when the rows fill a section past its capacity", async () => {
    // "الثالث الابتدائي - أ" has 9 of 25 seats taken.
    const rows = Array.from({ length: 17 }, () => row());
    const results = await preview(rows);
    expect(results.at(-1)?.issues.some((i) => i.level === "warning")).toBe(
      true,
    );
    expect(results[0]?.issues.some((i) => i.level === "warning")).toBe(false);
  });

  it("document numbers: duplicate in the file and against existing records", async () => {
    const existing = db.studentIdentity.find(
      (x) => x.documentNumber && x.documentType === "national_id",
    );
    const a = row({ identity: identity("1012345674") });
    const b = row({ identity: identity("1012345674") });
    const rows = [a, b];
    if (existing)
      rows.push(
        row({
          identity: {
            ...identity(existing.documentNumber ?? ""),
            nationality: existing.nationality,
          },
        }),
      );
    const results = await preview(rows);
    expect(errorsOf(results[1]!).join()).toContain("مكرر في الملف");
    if (existing)
      expect(errorsOf(results[2]!).join()).toContain("مسجل لطالب آخر");
  });

  it("refuses more than 2000 rows with a clear message", async () => {
    const rows = Array.from({ length: 2001 }, (_, i) => ({
      ...row(),
      rowNumber: i + 2,
    }));
    const e = await preview(rows).catch((x: unknown) => x);
    expect((e as AppError).message).toContain("2000");
  });

  it("needs students:create", async () => {
    actor = seed.users.accountant;
    expect(await codeOf(preview([row()]))).toBe("forbidden");
  });
});

describe("import batch", () => {
  it("an error in one row does not block the valid rows", async () => {
    const good = [row(), row()];
    const bad = row({ sectionName: "ي" });
    const results = await preview([good[0]!, bad, good[1]!]);
    const valid = [good[0]!, bad, good[1]!].filter(
      (_, i) => errorsOf(results[i]!).length === 0,
    );
    expect(valid).toHaveLength(2);
    const res = await importBatch(valid);
    expect(res.created).toBe(2);
  });

  it("refuses a batch that still has an error row (nothing written)", async () => {
    const before = db.students.length;
    expect(await codeOf(importBatch([row(), row({ sectionName: "ي" })]))).toBe(
      "conflict",
    );
    expect(db.students).toHaveLength(before);
  });

  it("links existing guardians and creates one guardian for siblings", async () => {
    const g = db.guardians[0]!;
    const guardiansBefore = db.guardians.length;
    const res = await importBatch([
      row({ guardianPhone: `0${g.phone.slice(4)}` }),
      row({ guardianPhone: "0551112233" }),
      row({ guardianPhone: "966551112233", firstName: "نايف" }),
    ]);
    expect(res).toMatchObject({
      created: 3,
      guardiansCreated: 1,
      linkedToExisting: 1,
    });
    expect(db.guardians).toHaveLength(guardiansBefore + 1);
    const [first, second, third] = res.studentIds;
    const guardianOf = (id: Id | undefined) =>
      db.studentGuardians.find((l) => l.studentId === id)?.guardianId;
    expect(guardianOf(first)).toBe(g.id);
    expect(guardianOf(second)).toBe(guardianOf(third));
  });

  it("writes one audit entry with the count, applies no fees", async () => {
    const auditBefore = db.auditLogs.length;
    const chargesBefore = db.studentCharges.length;
    const res = await importBatch([row(), row(), row()]);
    expect(db.auditLogs).toHaveLength(auditBefore + 1);
    expect(db.auditLogs.at(-1)).toMatchObject({
      action: "student.import",
      after: { count: 3 },
    });
    expect(db.studentCharges).toHaveLength(chargesBefore);
    expect(res.studentIds).toHaveLength(3);
  });

  it("is atomic: a failure half way leaves nothing behind", async () => {
    const counts = () => [
      db.students.length,
      db.guardians.length,
      db.enrollments.length,
      db.studentGuardians.length,
      db.auditLogs.length,
    ];
    const before = counts();
    armFault("import.midway");
    await expect(importBatch([row(), row(), row(), row()])).rejects.toThrow();
    expect(counts()).toEqual(before);
  });

  it("saves identity when the module is on and the user may write it", async () => {
    const res = await importBatch([row({ identity: identity("1023456786") })]);
    expect(
      db.studentIdentity.find((x) => x.studentId === res.studentIds[0])
        ?.documentNumber,
    ).toBe("1023456786");
  });

  it("ignores identity when the module is off", async () => {
    setup(["core"]);
    const res = await importBatch([row({ identity: identity("1023456786") })]);
    expect(
      db.studentIdentity.find((x) => x.studentId === res.studentIds[0])
        ?.documentNumber ?? null,
    ).toBeNull();
  });

  it("ignores identity without student_identity:update (branch manager)", async () => {
    actor = seed.users.branchManager;
    const [r] = await preview([row({ identity: identity("bad") })]);
    // Not checked at all: the column is ignored, not an error.
    expect(errorsOf(r!)).toEqual([]);
    const res = await importBatch([row({ identity: identity("1023456786") })]);
    expect(
      db.studentIdentity.find((x) => x.studentId === res.studentIds[0])
        ?.documentNumber ?? null,
    ).toBeNull();
  });
});
