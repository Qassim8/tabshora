/**
 * Students import (§5.4, §18.1): the checks of the preview and the batch.
 * Runs on the mock and on the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Guardian, Id, ImportRowInput, StudentIdentity } from "@/shared/schemas";
import { addDays } from "@/shared/dates";
import { AppError } from "@/shared/errors";
import { armFault } from "@/mocks/faults";
import { parityTargets, type Parity, type ParityOptions } from "@/test/parity";

describe.each(parityTargets)("students import (%s)", (kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const seed = () => h.seed;
  const db = () => h.seed.db;
  const mockOnly = (name: string, fn: () => Promise<void>) =>
    (kind === "mock" ? it : it.skip)(`${name} [mock only: fault injection]`, fn);

  const start = async (options?: ParityOptions) => {
    h = await make(options);
    await h.as("owner");
  };
  afterEach(async () => {
    armFault(null);
    await h.close();
  });

  const rowsOf = async (table: "students" | "guardians" | "enrollments" | "studentGuardians" | "auditLogs" | "charges") =>
    h.probe.rows(table);
  const identityOfStudent = async (studentId: Id | undefined) =>
    (await h.probe.rows<StudentIdentity>("studentIdentity", { studentId }))[0]?.documentNumber ?? null;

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
  branchId: seed().scenarios.branches.riyadh,
  academicYearId: seed().scenarios.currentYear,
});
const preview = (rows: ImportRowInput[]) =>
  svc().students.importPreview({ ...scope(), rows });
const importBatch = (rows: ImportRowInput[]) =>
  svc().students.importBatch({ ...scope(), rows });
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
  beforeEach(() => start());

  it("flags the same student twice in the file", async () => {
    const a = row();
    const b = { ...a, rowNumber: a.rowNumber + 100 };
    const [first, second] = await preview([a, b]);
    expect(errorsOf(first!)).toEqual([]);
    expect(errorsOf(second!).join()).toContain(`الصف ${a.rowNumber}`);
  });

  it("links an existing guardian whose phone is written differently", async () => {
    const g = db().guardians[0]!;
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
    const existing = db().studentIdentity.find(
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
    await h.as("accountant");
    expect(await codeOf(preview([row()]))).toBe("forbidden");
  });
});

describe("import batch", () => {
  it("an error in one row does not block the valid rows", async () => {
    await start();
    const good = [row(), row()];
    const bad = row({ sectionName: "ي" });
    const results = await preview([good[0]!, bad, good[1]!]);
    const valid = [good[0]!, bad, good[1]!].filter((_, i) => errorsOf(results[i]!).length === 0);
    expect(valid).toHaveLength(2);
    const res = await importBatch(valid);
    expect(res.created).toBe(2);
  });

  it("refuses a batch that still has an error row (nothing written)", async () => {
    await start();
    const before = (await rowsOf("students")).length;
    expect(await codeOf(importBatch([row(), row({ sectionName: "ي" })]))).toBe("conflict");
    expect(await rowsOf("students")).toHaveLength(before);
  });

  it("links existing guardians and creates one guardian for siblings", async () => {
    await start();
    const g = db().guardians[0]!;
    const guardiansBefore = (await rowsOf("guardians")).length;
    const res = await importBatch([
      row({ guardianPhone: `0${g.phone.slice(4)}` }),
      row({ guardianPhone: "0551112233" }),
      row({ guardianPhone: "966551112233", firstName: "نايف" }),
    ]);
    expect(res).toMatchObject({ created: 3, guardiansCreated: 1, linkedToExisting: 1 });
    expect(await rowsOf("guardians")).toHaveLength(guardiansBefore + 1);
    const [first, second, third] = res.studentIds;
    const guardianOf = async (id: Id | undefined) =>
      (await h.probe.rows<{ guardianId: Id }>("studentGuardians", { studentId: id }))[0]?.guardianId;
    expect(await guardianOf(first)).toBe(g.id);
    expect(await guardianOf(second)).toBe(await guardianOf(third));
    const made = await h.probe.rows<Guardian>("guardians", { id: await guardianOf(second) });
    expect(made[0]?.phone).toBe("+966551112233");
    // The payer's family account exists from the first child (DEC-024).
    expect(await h.probe.rows("familyAccounts", { guardianId: await guardianOf(second) })).toHaveLength(1);
  });

  it("gives the file consecutive student numbers", async () => {
    await start();
    const res = await importBatch([row(), row(), row()]);
    const numbers = [];
    for (const id of res.studentIds)
      numbers.push(Number((await h.probe.rows<{ studentNumber: string }>("students", { id }))[0]?.studentNumber.slice(2)));
    expect(numbers).toEqual([numbers[0], numbers[0]! + 1, numbers[0]! + 2]);
  });

  it("writes one audit entry with the count, applies no fees", async () => {
    await start();
    const auditBefore = (await rowsOf("auditLogs")).length;
    const chargesBefore = (await rowsOf("charges")).length;
    const res = await importBatch([row(), row(), row()]);
    const audit = await h.probe.rows<{ action: string; after: { count: number } }>("auditLogs");
    expect(audit).toHaveLength(auditBefore + 1);
    expect(audit.at(-1)).toMatchObject({ action: "student.import", after: { count: 3 } });
    expect(await rowsOf("charges")).toHaveLength(chargesBefore);
    expect(res.studentIds).toHaveLength(3);
  });

  mockOnly("is atomic: a failure half way leaves nothing behind", async () => {
    await start();
    const counts = async () =>
      Promise.all(
        (["students", "guardians", "enrollments", "studentGuardians", "auditLogs"] as const).map(
          async (t) => (await rowsOf(t)).length,
        ),
      );
    const before = await counts();
    armFault("import.midway");
    await expect(importBatch([row(), row(), row(), row()])).rejects.toThrow();
    expect(await counts()).toEqual(before);
  });

  it("saves identity when the module is on and the user may write it", async () => {
    await start();
    const res = await importBatch([row({ identity: identity("1023456786") })]);
    expect(await identityOfStudent(res.studentIds[0])).toBe("1023456786");
  });

  it("ignores identity when the module is off", async () => {
    await start({ modules: ["core"] });
    const res = await importBatch([row({ identity: identity("1023456786") })]);
    expect(await identityOfStudent(res.studentIds[0])).toBeNull();
  });

  it("ignores identity without student_identity:update (branch manager)", async () => {
    await start();
    await h.as("branchManager");
    const [r] = await preview([row({ identity: identity("bad") })]);
    // Not checked at all: the column is ignored, not an error.
    expect(errorsOf(r!)).toEqual([]);
    const res = await importBatch([row({ identity: identity("1023456786") })]);
    expect(await identityOfStudent(res.studentIds[0])).toBeNull();
  });
});
});
