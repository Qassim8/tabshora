import { beforeEach, describe, expect, it } from "vitest";
import type { Id, StudentExport } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import type { ModuleKey } from "@/shared/modules";
import { buildWorkbook } from "@/lib/excel";
import {
  studentColumns,
  studentsWorkbook,
} from "@/features/students/export/studentsWorkbook";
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

const as = (who: keyof Seed["users"]) => {
  actor = seed.users[who];
};
const ALL = [
  "basic",
  "enrollment",
  "guardians",
  "identity",
  "finance",
  "sensitive",
] as const;
const exportAll = (
  branchId: Id | null,
  extra: Partial<Parameters<typeof svc.students.exportAll>[0]> = {},
) =>
  svc.students.exportAll({
    branchId,
    academicYearId: seed.scenarios.currentYear,
    scope: "all",
    groups: [...ALL],
    ...extra,
  });

describe("students export: permissions and modules", () => {
  it("needs students:export", async () => {
    as("accountant");
    const err = await exportAll(seed.scenarios.branches.riyadh).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("forbidden");
  });

  it("drops groups the caller lacks (branch manager: no identity export)", async () => {
    as("branchManager");
    const data = await exportAll(seed.scenarios.branches.riyadh);
    expect(data.groups).toEqual(
      expect.arrayContaining(["basic", "enrollment", "finance", "sensitive"]),
    );
    expect(data.groups).not.toContain("identity");
    expect(data.students.every((s) => s.identity === null)).toBe(true);
    const headers = studentColumns(data).map((c) => c.header);
    expect(headers).not.toContain("رقم الوثيقة");
    expect(headers.some((h) => h.startsWith("المتبقي"))).toBe(true);
  });

  it("student affairs: no finance, identity allowed", async () => {
    as("studentAffairs");
    const data = await exportAll(seed.scenarios.branches.jeddah);
    expect(data.groups).not.toContain("finance");
    expect(data.groups).toContain("identity");
    expect(data.students.every((s) => s.finance === null)).toBe(true);
  });

  it("drops identity and finance when their modules are off", async () => {
    setup(["core"]);
    const data = await exportAll(seed.scenarios.branches.riyadh);
    expect(data.groups).not.toContain("identity");
    expect(data.groups).not.toContain("finance");
    const headers = studentColumns(data).map((c) => c.header);
    expect(headers).not.toContain("رقم الوثيقة");
    expect(headers.some((h) => h.startsWith("المتبقي"))).toBe(false);
    // Guardian identity is not in the guardians sheet either.
    expect(data.guardians.every((g) => g.identity === null)).toBe(true);
  });

  it("writes one audit entry with groups, count and scope, never values", async () => {
    const before = db.auditLogs.length;
    const data = await exportAll(seed.scenarios.branches.riyadh);
    const entry = db.auditLogs.at(-1);
    expect(db.auditLogs).toHaveLength(before + 1);
    expect(entry?.action).toBe("student.export");
    expect(entry?.after).toMatchObject({
      groups: data.groups,
      count: data.students.length,
      scope: "all",
    });
    const text = JSON.stringify(entry);
    const someDoc = data.students.find((s) => s.identity?.documentNumber)
      ?.identity?.documentNumber;
    if (someDoc) expect(text).not.toContain(someDoc);
  });
});

describe("students export: content", () => {
  it("never sums currencies: one set of columns per currency", async () => {
    const data = await exportAll(null);
    expect(data.currencies.length).toBeGreaterThan(1);
    for (const s of data.students)
      if (s.finance) {
        const codes = s.finance.map((f) => f.currency);
        expect(new Set(codes).size).toBe(codes.length);
      }
    const headers = studentColumns(data).map((c) => c.header);
    for (const { code } of data.currencies)
      expect(headers).toContain(`المتبقي (${code})`);
  });

  it("with multi-currency off shows only the branch currency", async () => {
    setup(["core", "fees", "cash", "identity"]);
    const data = await exportAll(seed.scenarios.branches.riyadh);
    expect(data.currencies).toHaveLength(1);
  });

  it("the guardians sheet has every relationship of the exported students", async () => {
    const data = await exportAll(seed.scenarios.branches.riyadh);
    const ids = new Set(data.students.map((s) => s.studentId));
    const links = db.studentGuardians.filter((l) => ids.has(l.studentId));
    expect(data.guardians).toHaveLength(links.length);
    expect(data.guardians.filter((g) => g.isPayer)).toHaveLength(
      new Set(links.filter((l) => l.isPayer).map((l) => l.studentId)).size,
    );
  });

  it("the filtered scope uses the list's filters and search (all pages)", async () => {
    const params = {
      branchId: seed.scenarios.branches.riyadh,
      academicYearId: seed.scenarios.currentYear,
      gender: "female" as const,
    };
    const list = await svc.students.list({ ...params, pageSize: 5 });
    const data = await svc.students.exportAll({
      ...params,
      scope: "filtered",
      groups: ["basic"],
    });
    expect(data.students).toHaveLength(list.total);
    expect(data.students.every((s) => s.gender === "female")).toBe(true);
    expect(list.total).toBeGreaterThan(5);
  });

  it("phones and document numbers are text cells; dates are dates", () => {
    const data = sample();
    const [students] = studentsWorkbook(data, "كل الطلاب");
    if (!students) throw new Error("no sheet");
    const col = (h: string) => students.headers.indexOf(h);
    const row = students.rows[0] ?? [];
    expect(row[col("هاتف ولي الأمر")]).toEqual({
      value: "+966501234567",
      numFmt: "@",
    });
    expect(row[col("رقم الوثيقة")]).toEqual({
      value: "0012345678",
      numFmt: "@",
    });
    expect(row[col("تاريخ الميلاد")]?.value).toBeInstanceOf(Date);
  });

  it("handles 2000 students in one workbook", async () => {
    const base = sample();
    const one = base.students[0];
    if (!one) throw new Error("no row");
    const data: StudentExport = {
      ...base,
      students: Array.from({ length: 2000 }, (_, i) => ({
        ...one,
        studentId: `id-${i}`,
        studentNumber: `S-${String(i).padStart(5, "0")}`,
      })),
    };
    const started = performance.now();
    const sheets = studentsWorkbook(data, "كل الطلاب");
    const buffer = await buildWorkbook(sheets);
    expect(sheets[0]?.rows).toHaveLength(2000);
    expect(buffer.byteLength).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(15_000);
  }, 30_000);
});

/** A hand-made export (no service) for layout checks. */
function sample(): StudentExport {
  return {
    meta: {
      schoolName: "مدرسة",
      branchName: "الرياض",
      yearName: "2026/2027",
      generatedAt: "2026-12-04T06:00:00.000Z",
      generatedLocal: "2026-12-04 09:00",
      userName: "مستخدم",
    },
    groups: ["basic", "enrollment", "guardians", "identity", "finance"],
    currencies: [{ code: "SAR", decimals: 2 }],
    students: [
      {
        studentId: "s1",
        studentNumber: "S-00001",
        firstName: "ليان",
        fatherName: "محمد",
        grandfatherName: null,
        familyName: "الحربي",
        fullName: "ليان محمد الحربي",
        gender: "female",
        birthDate: "2015-03-01",
        phone: null,
        status: "active",
        branchName: "الرياض",
        stageName: "الابتدائية",
        gradeName: "الثالث",
        sectionName: "أ",
        enrollmentDate: "2026-08-30",
        payerName: "محمد الحربي",
        payerRelation: "father",
        payerPhone: "+966501234567",
        identity: {
          nationality: "SA",
          documentType: "national_id",
          documentNumber: "0012345678",
          issueDate: null,
          expiryDate: null,
          issuePlace: null,
          placeOfBirth: null,
          motherFullName: null,
        },
        finance: [
          {
            currency: "SAR",
            grossMinor: 1000000,
            discountMinor: 0,
            paidMinor: 400000,
            remainingMinor: 600000,
            overdueMinor: 0,
          },
        ],
        standing: "remaining",
        sensitive: null,
      },
    ],
    guardians: [],
  };
}
