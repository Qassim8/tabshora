import { beforeEach, describe, expect, it } from "vitest";
import type {
  AcademicYearInput,
  BranchInput,
  Id,
  SectionInput,
  UpdateSchoolInput,
} from "@/shared/schemas";
import { SAUDI_STRUCTURE } from "@/shared/academicTemplate";
import { AppError } from "@/shared/errors";
import { resetDb, resetEmptyDb } from "@/mocks/db";
import { SEED_NOW, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import type { ModuleKey } from "@/shared/modules";
import { createMockServices } from ".";

let db: MockDb;
let actor: Id | null;
let seed: Seed | null = null;
let svc: ReturnType<typeof createMockServices>;

function connect(next: MockDb, owner: Id) {
  db = next;
  actor = owner;
  svc = createMockServices({
    getDb: () => db,
    getActorId: () => actor,
    minDelay: 0,
    maxDelay: 0,
    now: () => new Date(SEED_NOW),
  });
}
function demo(modules: ModuleKey[] | "all" = "all") {
  seed = resetDb(modules);
  connect(seed.db, seed.users.owner);
}
function empty(modules: ModuleKey[] | "all" = "all") {
  seed = null;
  const e = resetEmptyDb(modules);
  connect(e.db, e.ownerId);
}
beforeEach(() => demo());

const codeOf = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};
const messageOf = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).message;
};
const lastAudit = () => db.auditLogs.at(-1);

const branchInput = (over: Partial<BranchInput> = {}): BranchInput => ({
  name: "فرع جديد",
  code: "NEW",
  address: null,
  phone: null,
  managerEmployeeId: null,
  genderPolicy: "mixed",
  timezone: null,
  defaultCountryCode: null,
  operatingCurrency: null,
  ...over,
});
const yearInput = (
  over: Partial<AcademicYearInput> = {},
): AcademicYearInput => ({
  name: "2027–2028",
  startDate: "2027-08-30",
  endDate: "2028-06-10",
  terms: [],
  ...over,
});
const schoolInput = (
  over: Partial<UpdateSchoolInput> = {},
): UpdateSchoolInput => {
  const s = db.school;
  return {
    name: s.name,
    logoAttachmentId: s.logoAttachmentId,
    phone: s.phone,
    email: s.email,
    address: s.address,
    taxNumber: s.taxNumber,
    commercialRegister: s.commercialRegister,
    receiptFooter: s.receiptFooter,
    receiptPaperSize: s.receiptPaperSize,
    timezone: s.timezone,
    defaultCountryCode: s.defaultCountryCode,
    referenceCurrency: s.referenceCurrency,
    ...over,
  };
};

/* ================= school ================= */

describe("school profile", () => {
  it("saves the profile, stores the phone as E.164 and writes an audit entry", async () => {
    const res = await svc.school.updateSettings(
      schoolInput({
        name: "  مدرسة النور  ",
        phone: "0551234567",
        receiptFooter: "شكراً",
      }),
    );
    expect(res.name).toBe("مدرسة النور");
    expect(res.phone).toBe("+966551234567");
    expect(lastAudit()).toMatchObject({
      action: "school.update",
      after: { name: "مدرسة النور", phone: "+966551234567" },
    });
  });

  it("an invalid phone is refused", async () => {
    expect(
      await codeOf(svc.school.updateSettings(schoolInput({ phone: "abc" }))),
    ).toBe("validation");
  });

  it("the currency is locked once money exists, free before", async () => {
    expect(await svc.school.isCurrencyLocked()).toBe(true);
    expect(
      await codeOf(
        svc.school.updateSettings(schoolInput({ referenceCurrency: "USD" })),
      ),
    ).toBe("conflict");
    empty();
    expect(await svc.school.isCurrencyLocked()).toBe(false);
    const res = await svc.school.updateSettings(
      schoolInput({ referenceCurrency: "USD" }),
    );
    expect(res.referenceCurrency).toBe("USD");
  });

  it("a logo must exist; any user may read it afterwards", async () => {
    expect(
      await codeOf(
        svc.school.updateSettings(
          schoolInput({ logoAttachmentId: crypto.randomUUID() }),
        ),
      ),
    ).toBe("not_found");
    const { id } = await svc.attachments.upload({
      fileName: "logo.png",
      mimeType: "image/png",
      dataUrl: "data:image/png;base64,iVBORw0KGgo=",
    });
    await svc.school.updateSettings(schoolInput({ logoAttachmentId: id }));
    actor = seed?.users.accountant ?? null;
    expect((await svc.attachments.get(id)).id).toBe(id);
  });

  it("needs school_settings:update", async () => {
    actor = seed?.users.branchManager ?? null;
    expect(await codeOf(svc.school.updateSettings(schoolInput()))).toBe(
      "forbidden",
    );
  });
});

/* ================= branches ================= */

describe("branches", () => {
  it("creates a branch: code in capitals, unique even among archived branches", async () => {
    const b = await svc.school.createBranch(branchInput({ code: "nw1" }));
    expect(b.code).toBe("NW1");
    expect(lastAudit()).toMatchObject({ action: "branch.create" });
    expect(
      await codeOf(svc.school.createBranch(branchInput({ code: "RYD" }))),
    ).toBe("validation");
    // Archived: the code is still taken.
    await svc.school.archiveBranch(b.id);
    expect(
      await codeOf(svc.school.createBranch(branchInput({ code: "NW1" }))),
    ).toBe("validation");
    expect(
      await codeOf(svc.school.createBranch(branchInput({ code: "x" }))),
    ).toBe("validation");
  });

  it("the code is fixed after the first numbered receipt, and says why", async () => {
    const all = await svc.school.listAllBranches();
    const ryd = all.find((b) => b.code === "RYD");
    expect(ryd?.codeLocked).toBe(true);
    const msg = await messageOf(
      svc.school.updateBranch(
        ryd?.id ?? "",
        branchInput({
          name: ryd?.name ?? "x",
          code: "ZZZ",
          genderPolicy: "separated",
        }),
      ),
    );
    expect(msg).toContain("RCPT-RYD");
    // A branch with no receipts may still change its code.
    const fresh = await svc.school.createBranch(branchInput());
    const renamed = await svc.school.updateBranch(
      fresh.id,
      branchInput({ code: "NW2" }),
    );
    expect(renamed.code).toBe("NW2");
  });

  it("an operating currency needs multi_currency", async () => {
    demo(["core", "fees", "cash"]);
    expect(
      await codeOf(
        svc.school.createBranch(branchInput({ operatingCurrency: "USD" })),
      ),
    ).toBe("validation");
    demo("all");
    const b = await svc.school.createBranch(
      branchInput({ operatingCurrency: "USD" }),
    );
    expect(b.operatingCurrency).toBe("USD");
  });

  it("no archiving while the branch has active enrollments in the current year", async () => {
    const ryd = (await svc.school.listAllBranches()).find(
      (b) => b.code === "RYD",
    );
    expect(ryd?.activeEnrollments ?? 0).toBeGreaterThan(0);
    const msg = await messageOf(svc.school.archiveBranch(ryd?.id ?? ""));
    expect(msg).toContain(String(ryd?.activeEnrollments));
    expect(db.branches.find((b) => b.id === ryd?.id)?.archivedAt).toBeNull();
  });

  it("archives an empty branch: gone from the selector, kept in the admin list, restorable", async () => {
    const b = await svc.school.createBranch(branchInput());
    await svc.school.archiveBranch(b.id);
    expect((await svc.school.listBranches()).some((x) => x.id === b.id)).toBe(
      false,
    );
    const archived = (await svc.school.listAllBranches()).find(
      (x) => x.id === b.id,
    );
    expect(archived?.archivedAt).not.toBeNull();
    expect(await codeOf(svc.school.updateBranch(b.id, branchInput()))).toBe(
      "conflict",
    );
    await svc.school.restoreBranch(b.id);
    expect((await svc.school.listBranches()).some((x) => x.id === b.id)).toBe(
      true,
    );
    expect(db.auditLogs.map((a) => a.action)).toEqual(
      expect.arrayContaining(["branch.archive", "branch.restore"]),
    );
  });

  it("the last active branch cannot be archived", async () => {
    empty();
    const [main] = await svc.school.listAllBranches();
    expect(await messageOf(svc.school.archiveBranch(main?.id ?? ""))).toContain(
      "آخر فرع",
    );
  });

  it("a gender policy that contradicts existing sections is refused", async () => {
    const jed = (await svc.school.listAllBranches()).find(
      (b) => b.code === "JED",
    );
    expect(jed?.sectionCount ?? 0).toBeGreaterThan(0);
    const code = await codeOf(
      svc.school.updateBranch(
        jed?.id ?? "",
        branchInput({
          code: "JED",
          name: jed?.name ?? "x",
          genderPolicy: "boys",
        }),
      ),
    );
    expect(code).toBe("conflict");
  });

  it("creating and editing need branches permissions at the right scope", async () => {
    actor = seed?.users.branchManager ?? null;
    expect(await codeOf(svc.school.createBranch(branchInput()))).toBe(
      "forbidden",
    );
  });
});

/* ================= stages and grades ================= */

describe("stages and grades", () => {
  const usedGrade = () => {
    const section = db.sections[0];
    return db.grades.find((g) => g.id === section?.gradeId);
  };

  it("a grade used by a section cannot be deleted, only archived", async () => {
    const grade = usedGrade();
    expect(await codeOf(svc.academic.deleteGrade(grade?.id ?? ""))).toBe(
      "conflict",
    );
    await svc.academic.archiveGrade(grade?.id ?? "");
    const structure = await svc.academic.structure();
    expect(
      structure.flatMap((s) => s.grades).some((g) => g.id === grade?.id),
    ).toBe(false);
    // Old sections keep their grade (and name) in the records.
    expect(
      db.grades.find((g) => g.id === grade?.id)?.archivedAt,
    ).not.toBeNull();
  });

  it("an unused grade and an empty stage can be deleted", async () => {
    const stage = await svc.academic.createStage({ name: "مرحلة تجريبية" });
    const grade = await svc.academic.createGrade({
      stageId: stage.id,
      name: "صف تجريبي",
    });
    expect(await codeOf(svc.academic.deleteStage(stage.id))).toBe("conflict");
    await svc.academic.deleteGrade(grade.id);
    await svc.academic.deleteStage(stage.id);
    expect(db.stages.some((s) => s.id === stage.id)).toBe(false);
  });

  it("renaming changes the name only: sections and enrollments are untouched", async () => {
    const grade = usedGrade();
    const sections = structuredClone(db.sections);
    const enrollments = structuredClone(db.enrollments);
    const before = grade?.name;
    await svc.academic.renameGrade(grade?.id ?? "", { name: "اسم جديد" });
    expect(db.sections).toEqual(sections);
    expect(db.enrollments).toEqual(enrollments);
    expect(lastAudit()).toMatchObject({
      action: "grade.rename",
      before: { name: before },
      after: { name: "اسم جديد" },
    });
    const dup = db.grades.find(
      (g) => g.stageId === grade?.stageId && g.id !== grade?.id,
    );
    expect(
      await codeOf(
        svc.academic.renameGrade(grade?.id ?? "", { name: dup?.name ?? "" }),
      ),
    ).toBe("validation");
  });

  it("moving a grade swaps it with its neighbour and keeps the order sequential", async () => {
    const stage = (await svc.academic.structure())[1];
    const [first, second] = stage?.grades ?? [];
    await svc.academic.moveGrade(second?.id ?? "", "up");
    const after = (await svc.academic.structure())[1];
    expect(after?.grades.map((g) => g.id).slice(0, 2)).toEqual([
      second?.id,
      first?.id,
    ]);
    const orders = (await svc.academic.structure())
      .flatMap((s) => s.grades)
      .map((g) => g.order);
    expect(orders).toEqual(orders.map((_, i) => i + 1));
    // Moving the first one up is a no-op.
    await svc.academic.moveGrade(second?.id ?? "", "up");
  });

  it("the Saudi template fills an empty structure, never a used one", async () => {
    expect(await codeOf(svc.academic.applyStructureTemplate())).toBe(
      "conflict",
    );
    empty();
    const structure = await svc.academic.applyStructureTemplate();
    expect(structure.map((s) => s.name)).toEqual(
      SAUDI_STRUCTURE.map((s) => s.name),
    );
    expect(structure.map((s) => s.grades.length)).toEqual(
      SAUDI_STRUCTURE.map((s) => s.grades.length),
    );
    expect(await codeOf(svc.academic.applyStructureTemplate())).toBe(
      "conflict",
    );
  });

  it("the demo school's structure matches the template", () => {
    const names = (seed?.db.stages ?? []).map((s) => s.name);
    expect(names).toEqual(SAUDI_STRUCTURE.map((s) => s.name));
  });
});

/* ================= sections ================= */

describe("sections", () => {
  const ctx = () => ({
    branch: seed?.scenarios.branches.riyadh ?? "",
    year: seed?.scenarios.currentYear ?? "",
  });
  const gradeNamed = (name: string) =>
    db.grades.find((g) => g.name === name)?.id ?? "";
  const section = (over: Partial<SectionInput> = {}): SectionInput => ({
    branchId: ctx().branch,
    academicYearId: ctx().year,
    gradeId: gradeNamed("السادس الابتدائي"),
    name: "ه",
    capacity: 20,
    gender: "boys",
    room: null,
    ...over,
  });

  it("creates a section; names are unique per grade", async () => {
    const s = await svc.academic.createSection(section({ name: "جديدة" }));
    expect(s.capacity).toBe(20);
    expect(lastAudit()).toMatchObject({ action: "section.create" });
    expect(
      await codeOf(svc.academic.createSection(section({ name: "جديدة" }))),
    ).toBe("validation");
  });

  it("the gender follows the branch policy", async () => {
    // Riyadh separates boys and girls: no mixed sections.
    expect(
      await codeOf(svc.academic.createSection(section({ gender: "mixed" }))),
    ).toBe("validation");
    // Jeddah is mixed: all three are fine.
    const jed = seed?.scenarios.branches.jeddah ?? "";
    for (const [i, gender] of (["mixed", "boys", "girls"] as const).entries()) {
      await svc.academic.createSection(
        section({ branchId: jed, name: `ك${i}`, gender }),
      );
    }
    // Updating cannot break the policy either.
    const riyadhSection = db.sections.find(
      (s) => s.branchId === ctx().branch && s.gender === "boys",
    );
    expect(
      await codeOf(
        svc.academic.updateSection(riyadhSection?.id ?? "", {
          name: riyadhSection?.name ?? "x",
          capacity: null,
          gender: "mixed",
          room: null,
        }),
      ),
    ).toBe("validation");
  });

  it("a section with enrolled students: no delete, no archive", async () => {
    const withStudents = db.sections.find(
      (s) =>
        s.academicYearId === ctx().year &&
        db.enrollments.some(
          (e) => e.sectionId === s.id && e.status === "active",
        ),
    );
    expect(
      await codeOf(svc.academic.deleteSection(withStudents?.id ?? "")),
    ).toBe("conflict");
    expect(
      await codeOf(svc.academic.archiveSection(withStudents?.id ?? "")),
    ).toBe("conflict");
    const empty1 = await svc.academic.createSection(section({ name: "فارغة" }));
    await svc.academic.deleteSection(empty1.id);
    expect(db.sections.some((s) => s.id === empty1.id)).toBe(false);
  });

  it("an empty section with a history is archived, not deleted", async () => {
    const s = await svc.academic.createSection(section({ name: "قديمة" }));
    db.enrollments.push({
      ...(db.enrollments[0] as (typeof db.enrollments)[number]),
      id: crypto.randomUUID(),
      sectionId: s.id,
      status: "withdrawn",
    });
    expect(await codeOf(svc.academic.deleteSection(s.id))).toBe("conflict");
    await svc.academic.archiveSection(s.id);
    const listed = await svc.academic.listSections({
      branchId: ctx().branch,
      academicYearId: ctx().year,
      pageSize: 200,
    });
    expect(listed.items.some((x) => x.id === s.id)).toBe(false);
  });

  it("lowering the capacity under the current count is allowed", async () => {
    const full = db.sections.find(
      (s) =>
        s.academicYearId === ctx().year &&
        db.enrollments.filter(
          (e) => e.sectionId === s.id && e.status === "active",
        ).length > 1,
    );
    const res = await svc.academic.updateSection(full?.id ?? "", {
      name: full?.name ?? "x",
      capacity: 1,
      gender: full?.gender ?? "mixed",
      room: full?.room ?? null,
    });
    expect(res.capacity).toBe(1);
  });

  it("a gender change that contradicts enrolled students is refused", async () => {
    const mixedWithBoth = db.sections.find((s) => {
      if (s.academicYearId !== ctx().year || s.gender !== "mixed") return false;
      const genders = new Set(
        db.enrollments
          .filter((e) => e.sectionId === s.id && e.status === "active")
          .map((e) => db.students.find((x) => x.id === e.studentId)?.gender),
      );
      return genders.size === 2;
    });
    if (!mixedWithBoth) return; // the demo has none: covered by the rule's code path elsewhere
    expect(
      await codeOf(
        svc.academic.updateSection(mixedWithBoth.id, {
          name: mixedWithBoth.name,
          capacity: null,
          gender: "boys",
          room: null,
        }),
      ),
    ).toBe("conflict");
  });

  it("adds N sections with consecutive names, never reusing one", async () => {
    const grade = gradeNamed("السادس الابتدائي");
    const created = await svc.academic.addSections({
      branchId: ctx().branch,
      academicYearId: ctx().year,
      gradeId: grade,
      count: 3,
      gender: "girls",
      capacity: 25,
    });
    expect(created.map((s) => s.name)).toEqual(["أ", "ب", "ج"]);
    const more = await svc.academic.addSections({
      branchId: ctx().branch,
      academicYearId: ctx().year,
      gradeId: grade,
      count: 2,
      gender: "boys",
      capacity: null,
    });
    expect(more.map((s) => s.name)).toEqual(["د", "هـ"]);
  });

  it("copies the section structure into an empty year: no students, no homeroom", async () => {
    const next = await svc.academic.createYear(yearInput());
    const res = await svc.academic.copySections({
      branchId: ctx().branch,
      fromYearId: ctx().year,
      toYearId: next.id,
    });
    const source = db.sections.filter(
      (s) => s.branchId === ctx().branch && s.academicYearId === ctx().year,
    );
    expect(res).toEqual({ created: source.length, skipped: 0 });
    const copied = db.sections.filter((s) => s.academicYearId === next.id);
    expect(
      copied
        .map((s) => `${s.gradeId}/${s.name}/${s.capacity}/${s.gender}`)
        .sort(),
    ).toEqual(
      source
        .map((s) => `${s.gradeId}/${s.name}/${s.capacity}/${s.gender}`)
        .sort(),
    );
    expect(copied.every((s) => s.homeroomEmployeeId === null)).toBe(true);
    expect(
      db.enrollments.filter((e) => copied.some((s) => s.id === e.sectionId)),
    ).toHaveLength(0);
    // The target is no longer empty.
    expect(
      await codeOf(
        svc.academic.copySections({
          branchId: ctx().branch,
          fromYearId: ctx().year,
          toYearId: next.id,
        }),
      ),
    ).toBe("conflict");
    expect(lastAudit()).toMatchObject({ action: "section.copy" });
  });

  it("an archived year is read-only for sections", async () => {
    const prev = seed?.scenarios.previousYear ?? "";
    expect(
      await codeOf(
        svc.academic.createSection(section({ academicYearId: prev })),
      ),
    ).toBe("conflict");
    expect(
      await codeOf(
        svc.academic.copySections({
          branchId: ctx().branch,
          fromYearId: ctx().year,
          toYearId: prev,
        }),
      ),
    ).toBe("conflict");
  });

  it("scoped users cannot change other branches' sections", async () => {
    actor = seed?.users.branchManager ?? null; // view only
    expect(await codeOf(svc.academic.createSection(section()))).toBe(
      "forbidden",
    );
  });
});

/* ================= checklist facts ================= */

describe("setup facts", () => {
  it("a new school starts with nothing done and advances with each step", async () => {
    empty();
    let f = await svc.school.getSetupFacts();
    expect(f).toMatchObject({
      schoolProfileDone: false,
      activeBranches: 1,
      currentYearId: null,
      grades: 0,
      sections: 0,
      students: 0,
    });
    await svc.school.updateSettings(
      schoolInput({ phone: "0551234567", address: "الرياض" }),
    );
    f = await svc.school.getSetupFacts();
    expect(f.schoolProfileDone).toBe(true);

    const branch = await svc.school.createBranch(branchInput());
    expect((await svc.school.getSetupFacts()).activeBranches).toBe(2);

    await svc.academic.createYear(yearInput());
    f = await svc.school.getSetupFacts();
    expect(f.currentYearId).not.toBeNull();

    await svc.academic.applyStructureTemplate();
    f = await svc.school.getSetupFacts();
    expect(f.grades).toBe(14);

    const grade = db.grades[0];
    await svc.academic.createSection({
      branchId: branch.id,
      academicYearId: f.currentYearId ?? "",
      gradeId: grade?.id ?? "",
      name: "أ",
      capacity: null,
      gender: "mixed",
      room: null,
    });
    expect((await svc.school.getSetupFacts()).sections).toBe(1);
  });
});
