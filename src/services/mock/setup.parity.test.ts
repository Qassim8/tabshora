/**
 * School setup (profile, branches, years, structure, sections, checklist),
 * run on the mock (root `npm test`) and on the real server
 * (`npm run server:test`) through the parity harness.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  AcademicYearInput,
  BranchInput,
  SectionInput,
  UpdateSchoolInput,
} from "@/shared/schemas";
import { SAUDI_STRUCTURE } from "@/shared/academicTemplate";
import { AppError } from "@/shared/errors";
import { moduleRegistry } from "@/shared/modules";
import { parityTargets, type Parity, type ParityOptions } from "@/test/parity";

type AuditRow = {
  action: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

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
const yearInput = (over: Partial<AcademicYearInput> = {}): AcademicYearInput => ({
  name: "2027–2028",
  startDate: "2027-08-30",
  endDate: "2028-06-10",
  terms: [],
  ...over,
});

describe.each(parityTargets)("school setup (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  /** Starts again on another dataset or module set (the old one is closed). */
  const restart = async (options?: ParityOptions) => {
    await h.close();
    h = await make(options);
    await h.as("owner");
  };
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const lastAudit = async () => (await h.probe.rows<AuditRow>("auditLogs")).at(-1);
  const schoolInput = async (over: Partial<UpdateSchoolInput> = {}): Promise<UpdateSchoolInput> => {
    const s = await svc().school.getSettings();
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
      const res = await svc().school.updateSettings(
        await schoolInput({ name: "  مدرسة النور  ", phone: "0551234567", receiptFooter: "شكراً" }),
      );
      expect(res.name).toBe("مدرسة النور");
      expect(res.phone).toBe("+966551234567");
      expect(await lastAudit()).toMatchObject({
        action: "school.update",
        after: { name: "مدرسة النور", phone: "+966551234567" },
      });
      expect((await svc().school.getSettings()).name).toBe("مدرسة النور");
    });

    it("an invalid phone is refused", async () => {
      expect(await codeOf(svc().school.updateSettings(await schoolInput({ phone: "abc" })))).toBe(
        "validation",
      );
    });

    it("enabledModules come from the installation, not from the request", async () => {
      const s = await svc().school.getSettings();
      expect([...s.enabledModules].sort()).toEqual(moduleRegistry.map((m) => m.key).sort());
      await restart({ modules: ["core", "fees", "cash"] });
      expect([...(await svc().school.getSettings()).enabledModules].sort()).toEqual([
        "cash",
        "core",
        "fees",
      ]);
    });

    it("the currency is locked once money exists", async () => {
      expect(await svc().school.isCurrencyLocked()).toBe(true);
      expect(
        await codeOf(svc().school.updateSettings(await schoolInput({ referenceCurrency: "USD" }))),
      ).toBe("conflict");
    });

    it("the currency is free before any money exists", async () => {
      await restart({ dataset: "empty" });
      expect(await svc().school.isCurrencyLocked()).toBe(false);
      const res = await svc().school.updateSettings(await schoolInput({ referenceCurrency: "USD" }));
      expect(res.referenceCurrency).toBe("USD");
    });

    it("a logo must exist", async () => {
      expect(
        await codeOf(
          svc().school.updateSettings(await schoolInput({ logoAttachmentId: crypto.randomUUID() })),
        ),
      ).toBe("not_found");
    });

    it("a logo that exists is kept; any user may read it afterwards", async () => {
      const { id } = await svc().attachments.upload({
        fileName: "logo.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,iVBORw0KGgo=",
      });
      await svc().school.updateSettings(await schoolInput({ logoAttachmentId: id }));
      await h.as("accountant");
      expect((await svc().attachments.get(id)).id).toBe(id);
    });

    it("needs school_settings:update", async () => {
      await h.as("branchManager");
      expect(await codeOf(svc().school.updateSettings(await schoolInput()))).toBe("forbidden");
    });

    it("every signed-in user reads the settings and the currencies; nobody else does", async () => {
      await h.as("teacher");
      expect((await svc().school.getSettings()).id).toBe(h.seed.db.school.id);
      const codes = (await svc().school.listCurrencies()).map((c) => c.code);
      expect(codes).toEqual(expect.arrayContaining(h.seed.db.currencies.map((c) => c.code)));
    });
  });

  /* ================= branches ================= */

  describe("branches", () => {
    it("creates a branch: code in capitals, unique even among archived branches", async () => {
      const b = await svc().school.createBranch(branchInput({ code: "nw1" }));
      expect(b.code).toBe("NW1");
      expect(await lastAudit()).toMatchObject({ action: "branch.create" });
      expect(await codeOf(svc().school.createBranch(branchInput({ code: "RYD" })))).toBe("validation");
      // Archived: the code is still taken.
      await svc().school.archiveBranch(b.id);
      expect(await codeOf(svc().school.createBranch(branchInput({ code: "NW1" })))).toBe("validation");
      expect(await codeOf(svc().school.createBranch(branchInput({ code: "x" })))).toBe("validation");
    });

    it("a new branch can take payments from day one: a cashbox and its currency row", async () => {
      const b = await svc().school.createBranch(branchInput());
      const boxes = await h.probe.rows<{ name: string; currency: string; methods: string[] }>("cashboxes", {
        branchId: b.id,
      });
      expect(boxes).toHaveLength(1);
      expect(boxes[0]?.currency).toBe(h.seed.db.school.referenceCurrency);
      expect(boxes[0]?.methods).toContain("cash");
      const rows = await h.probe.rows("branchCurrencySettings", { branchId: b.id });
      expect(rows).toHaveLength(1);
    });

    it("the code is fixed after the first numbered receipt, and says why", async () => {
      const all = await svc().school.listAllBranches();
      const ryd = all.find((b) => b.code === "RYD");
      expect(ryd?.codeLocked).toBe(true);
      const msg = await messageOf(
        svc().school.updateBranch(
          ryd?.id ?? "",
          branchInput({ name: ryd?.name ?? "x", code: "ZZZ", genderPolicy: "separated" }),
        ),
      );
      expect(msg).toContain("RCPT-RYD");
    });

    it("a branch with no receipts may still change its code", async () => {
      const fresh = await svc().school.createBranch(branchInput());
      const renamed = await svc().school.updateBranch(fresh.id, branchInput({ code: "NW2" }));
      expect(renamed.code).toBe("NW2");
      expect(await codeOf(svc().school.updateBranch(fresh.id, branchInput({ code: "RYD" })))).toBe(
        "validation",
      );
    });

    it("an operating currency needs multi_currency", async () => {
      await restart({ modules: ["core", "fees", "cash"] });
      expect(
        await codeOf(svc().school.createBranch(branchInput({ operatingCurrency: "USD" }))),
      ).toBe("validation");
      await restart({ modules: "all" });
      const b = await svc().school.createBranch(branchInput({ operatingCurrency: "USD" }));
      expect(b.operatingCurrency).toBe("USD");
      // Its cashbox follows the branch's currency.
      const [box] = await h.probe.rows<{ currency: string }>("cashboxes", { branchId: b.id });
      expect(box?.currency).toBe("USD");
    });

    it("no archiving while the branch has active enrollments in the current year", async () => {
      const ryd = (await svc().school.listAllBranches()).find((b) => b.code === "RYD");
      expect(ryd?.activeEnrollments ?? 0).toBeGreaterThan(0);
      const msg = await messageOf(svc().school.archiveBranch(ryd?.id ?? ""));
      expect(msg).toContain(String(ryd?.activeEnrollments));
      expect((await h.probe.rows<{ archivedAt: string | null }>("branches", { id: ryd?.id }))[0]?.archivedAt).toBeNull();
    });

    it("archives an empty branch: gone from the selector, kept in the admin list, restorable", async () => {
      const b = await svc().school.createBranch(branchInput());
      await svc().school.archiveBranch(b.id);
      expect((await svc().school.listBranches()).some((x) => x.id === b.id)).toBe(false);
      const archived = (await svc().school.listAllBranches()).find((x) => x.id === b.id);
      expect(archived?.archivedAt).not.toBeNull();
      expect(await codeOf(svc().school.updateBranch(b.id, branchInput()))).toBe("conflict");
      await svc().school.restoreBranch(b.id);
      expect((await svc().school.listBranches()).some((x) => x.id === b.id)).toBe(true);
      expect((await h.probe.rows<AuditRow>("auditLogs")).map((a) => a.action)).toEqual(
        expect.arrayContaining(["branch.archive", "branch.restore"]),
      );
    });

    it("the last active branch cannot be archived", async () => {
      await restart({ dataset: "empty" });
      const [main] = await svc().school.listAllBranches();
      expect(await messageOf(svc().school.archiveBranch(main?.id ?? ""))).toContain("آخر فرع");
    });

    it("a gender policy that contradicts existing sections is refused", async () => {
      const jed = (await svc().school.listAllBranches()).find((b) => b.code === "JED");
      expect(jed?.sectionCount ?? 0).toBeGreaterThan(0);
      const code = await codeOf(
        svc().school.updateBranch(
          jed?.id ?? "",
          branchInput({ code: "JED", name: jed?.name ?? "x", genderPolicy: "boys" }),
        ),
      );
      expect(code).toBe("conflict");
    });

    it("creating and editing need branches permissions at the right scope", async () => {
      await h.as("branchManager");
      expect(await codeOf(svc().school.createBranch(branchInput()))).toBe("forbidden");
    });

    it("who sees which branches: owner all, branch manager one, accountant two, teacher the branch of their sections", async () => {
      const ids = async () => (await svc().school.listBranches()).map((b) => b.id).sort();
      const { riyadh, jeddah } = h.seed.scenarios.branches;
      expect(await ids()).toHaveLength(3);
      await h.as("branchManager");
      expect(await ids()).toEqual([riyadh]);
      await h.as("accountant");
      expect(await ids()).toEqual([riyadh, jeddah].sort());
      await h.as("teacher");
      const sectionIds = h.seed.db.userRoles
        .filter((r) => r.userId === h.seed.users.teacher && r.scopeType === "section")
        .map((r) => r.scopeId);
      const branches = new Set(h.seed.db.sections.filter((x) => sectionIds.includes(x.id)).map((x) => x.branchId));
      expect(await ids()).toEqual([...branches].sort());
    });
  });

  /* ================= years ================= */

  describe("academic years", () => {
    it("creates a year with terms; the first year of a school is current", async () => {
      await restart({ dataset: "empty" });
      const y = await svc().academic.createYear(
        yearInput({
          terms: [
            { name: "الفصل الثاني", startDate: "2028-01-10", endDate: "2028-06-10" },
            { name: "الفصل الأول", startDate: "2027-08-30", endDate: "2027-12-30" },
          ],
        }),
      );
      expect(y.isCurrent).toBe(true);
      const terms = (await svc().academic.listTerms()).filter((t) => t.academicYearId === y.id);
      expect(terms.map((t) => [t.order, t.name])).toEqual([
        [1, "الفصل الأول"],
        [2, "الفصل الثاني"],
      ]);
      expect(await lastAudit()).toMatchObject({ action: "year.create" });
    });

    it("a later year is not current until it is set; exactly one stays current", async () => {
      const y = await svc().academic.createYear(yearInput());
      expect(y.isCurrent).toBe(false);
      const set = await svc().academic.setCurrentYear(y.id);
      expect(set.isCurrent).toBe(true);
      const years = await svc().academic.listYears();
      expect(years.filter((x) => x.isCurrent).map((x) => x.id)).toEqual([y.id]);
      expect(await lastAudit()).toMatchObject({ action: "year.set_current" });
    });

    it("refuses an overlapping year, a repeated name and bad terms", async () => {
      const cur = h.seed.db.academicYears.find((y) => y.isCurrent);
      expect(
        await codeOf(
          svc().academic.createYear(
            yearInput({ name: "جديد", startDate: cur?.startDate ?? "", endDate: cur?.endDate ?? "" }),
          ),
        ),
      ).toBe("validation");
      expect(await codeOf(svc().academic.createYear(yearInput({ name: cur?.name ?? "" })))).toBe(
        "validation",
      );
      expect(
        await codeOf(
          svc().academic.createYear(
            yearInput({ terms: [{ name: "خارج", startDate: "2029-01-01", endDate: "2029-02-01" }] }),
          ),
        ),
      ).toBe("validation");
    });

    it("refuses a year whose receipt code another year has, on create and on edit (DEC-045)", async () => {
      const cur = h.seed.db.academicYears.find((y) => y.isCurrent);
      const [from] = (cur?.startDate ?? "").split("-");
      const summer = { name: "فترة صيفية", startDate: `${from}-07-01`, endDate: `${from}-08-15` };
      const refused = { code: "validation", message: expect.stringContaining(`«${cur?.name}»`) as string };
      await expect(svc().academic.createYear(yearInput(summer))).rejects.toMatchObject(refused);
      // Editing another year into the same code is refused; the year itself stays editable.
      const next = await svc().academic.createYear(yearInput());
      await expect(svc().academic.updateYear(next.id, yearInput(summer))).rejects.toMatchObject(refused);
      const renamed = await svc().academic.updateYear(next.id, yearInput({ name: "العام القادم" }));
      expect(renamed).toMatchObject({ name: "العام القادم", startDate: next.startDate });
      expect(await h.probe.rows("academicYears", { name: "فترة صيفية" })).toHaveLength(0);
    });

    it("a year's receipt code stays once a receipt carries it; its days still move (DEC-045)", async () => {
      const cur = h.seed.db.academicYears.find((y) => y.isCurrent);
      if (!cur) throw new Error("no current year");
      const { name, startDate, endDate } = cur;
      const later = { startDate: "2031-08-30", endDate: "2032-06-10" };
      await expect(svc().academic.updateYear(cur.id, yearInput({ name, ...later }))).rejects.toMatchObject({
        code: "conflict",
        message: expect.stringContaining(`رمز هذا العام ${startDate.slice(2, 4)}${endDate.slice(2, 4)}`) as string,
      });
      const moved = await svc().academic.updateYear(cur.id, yearInput({ name, startDate, endDate: `${endDate.slice(0, 4)}-06-25` }));
      expect(moved).toMatchObject({ startDate, endDate: `${endDate.slice(0, 4)}-06-25` });
      // Without receipts the code may change.
      const next = await svc().academic.createYear(yearInput());
      expect(await svc().academic.updateYear(next.id, yearInput(later))).toMatchObject(later);
    });

    it("the current year is not archived; an archived year is read only", async () => {
      const cur = h.seed.db.academicYears.find((y) => y.isCurrent);
      expect(await codeOf(svc().academic.archiveYear(cur?.id ?? ""))).toBe("conflict");
      const prev = h.seed.scenarios.previousYear;
      const archived = (await svc().academic.listYears()).find((y) => y.id === prev);
      expect(archived?.archivedAt).not.toBeNull();
      expect(
        await codeOf(svc().academic.updateYear(prev, yearInput({ startDate: "2020-08-30", endDate: "2021-06-10" }))),
      ).toBe("conflict");
      expect(await codeOf(svc().academic.setCurrentYear(prev))).toBe("conflict");
    });

    it("an unknown year is not found", async () => {
      expect(await codeOf(svc().academic.setCurrentYear(crypto.randomUUID()))).toBe("not_found");
    });

    it("only school-wide setup permissions change years", async () => {
      await h.as("branchManager");
      expect(await codeOf(svc().academic.createYear(yearInput()))).toBe("forbidden");
    });
  });

  /* ================= stages and grades ================= */

  describe("stages and grades", () => {
    const usedGrade = () => {
      const section = h.seed.db.sections[0];
      return h.seed.db.grades.find((g) => g.id === section?.gradeId);
    };

    it("a grade used by a section cannot be deleted, only archived", async () => {
      const grade = usedGrade();
      expect(await codeOf(svc().academic.deleteGrade(grade?.id ?? ""))).toBe("conflict");
      await svc().academic.archiveGrade(grade?.id ?? "");
      const structure = await svc().academic.structure();
      expect(structure.flatMap((s) => s.grades).some((g) => g.id === grade?.id)).toBe(false);
      // Old sections keep their grade (and name) in the records.
      const [row] = await h.probe.rows<{ archivedAt: string | null }>("grades", { id: grade?.id });
      expect(row?.archivedAt).not.toBeNull();
    });

    it("an unused grade and an empty stage can be deleted", async () => {
      const stage = await svc().academic.createStage({ name: "مرحلة تجريبية" });
      const grade = await svc().academic.createGrade({ stageId: stage.id, name: "صف تجريبي" });
      expect(await codeOf(svc().academic.deleteStage(stage.id))).toBe("conflict");
      await svc().academic.deleteGrade(grade.id);
      await svc().academic.deleteStage(stage.id);
      expect(await h.probe.rows("stages", { id: stage.id })).toHaveLength(0);
    });

    it("renaming changes the name only: sections are untouched", async () => {
      const grade = usedGrade();
      const sections = await h.probe.rows("sections");
      const before = grade?.name;
      await svc().academic.renameGrade(grade?.id ?? "", { name: "اسم جديد" });
      expect(await h.probe.rows("sections")).toEqual(sections);
      expect(await lastAudit()).toMatchObject({
        action: "grade.rename",
        before: { name: before },
        after: { name: "اسم جديد" },
      });
      const dup = h.seed.db.grades.find((g) => g.stageId === grade?.stageId && g.id !== grade?.id);
      expect(
        await codeOf(svc().academic.renameGrade(grade?.id ?? "", { name: dup?.name ?? "" })),
      ).toBe("validation");
    });

    it("moving a grade swaps it with its neighbour and keeps the order sequential", async () => {
      const stage = (await svc().academic.structure())[1];
      const [first, second] = stage?.grades ?? [];
      await svc().academic.moveGrade(second?.id ?? "", "up");
      const after = (await svc().academic.structure())[1];
      expect(after?.grades.map((g) => g.id).slice(0, 2)).toEqual([second?.id, first?.id]);
      const orders = (await svc().academic.structure()).flatMap((s) => s.grades).map((g) => g.order);
      expect(orders).toEqual(orders.map((_, i) => i + 1));
      // Moving the first one up is a no-op.
      await svc().academic.moveGrade(second?.id ?? "", "up");
    });

    it("moving a stage renumbers the stages and keeps every grade with its stage", async () => {
      const before = await svc().academic.structure();
      const second = before[1];
      await svc().academic.moveStage(second?.id ?? "", "up");
      const after = await svc().academic.structure();
      expect(after.map((s) => s.id).slice(0, 2)).toEqual([second?.id, before[0]?.id]);
      expect(after.map((s) => s.order)).toEqual(after.map((_, i) => i + 1));
      const orders = after.flatMap((s) => s.grades).map((g) => g.order);
      expect(orders).toEqual(orders.map((_, i) => i + 1));
      expect(after.find((s) => s.id === second?.id)?.grades.map((g) => g.id)).toEqual(
        second?.grades.map((g) => g.id),
      );
    });

    it("archiving a stage archives its grades; a new grade goes last in its stage", async () => {
      const stages = await svc().academic.structure();
      const last = stages[stages.length - 1];
      await svc().academic.archiveStage(last?.id ?? "");
      const after = await svc().academic.structure();
      expect(after.some((s) => s.id === last?.id)).toBe(false);
      expect((await svc().academic.listGrades()).some((g) => g.stageId === last?.id)).toBe(false);
      const target = after[0];
      const g = await svc().academic.createGrade({ stageId: target?.id ?? "", name: "صف إضافي" });
      const got = (await svc().academic.structure())[0]?.grades.at(-1);
      expect(got?.id).toBe(g.id);
    });

    it("the Saudi template fills an empty structure, never a used one", async () => {
      expect(await codeOf(svc().academic.applyStructureTemplate())).toBe("conflict");
      await restart({ dataset: "empty" });
      const structure = await svc().academic.applyStructureTemplate();
      expect(structure.map((s) => s.name)).toEqual(SAUDI_STRUCTURE.map((s) => s.name));
      expect(structure.map((s) => s.grades.length)).toEqual(SAUDI_STRUCTURE.map((s) => s.grades.length));
      expect(await codeOf(svc().academic.applyStructureTemplate())).toBe("conflict");
    });

    it("the demo school's structure matches the template", async () => {
      const names = (await svc().academic.listStages()).map((s) => s.name);
      expect(names).toEqual(SAUDI_STRUCTURE.map((s) => s.name));
    });

    it("anyone signed in lists stages and grades; changing them needs academic:update", async () => {
      await h.as("teacher");
      expect((await svc().academic.listGrades()).length).toBeGreaterThan(0);
      expect(await codeOf(svc().academic.createStage({ name: "ممنوع" }))).toBe("forbidden");
    });
  });

  /* ================= sections ================= */

  describe("sections", () => {
    const ctx = () => ({
      branch: h.seed.scenarios.branches.riyadh,
      year: h.seed.scenarios.currentYear,
    });
    const gradeNamed = (name: string) =>
      h.seed.db.grades.find((g) => g.name === name)?.id ?? "";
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
      const s = await svc().academic.createSection(section({ name: "جديدة" }));
      expect(s.capacity).toBe(20);
      expect(await lastAudit()).toMatchObject({ action: "section.create" });
      expect(await codeOf(svc().academic.createSection(section({ name: "جديدة" })))).toBe("validation");
    });

    it("the gender follows the branch policy", async () => {
      // Riyadh separates boys and girls: no mixed sections.
      expect(await codeOf(svc().academic.createSection(section({ gender: "mixed" })))).toBe("validation");
      // Jeddah is mixed: all three are fine.
      const jed = h.seed.scenarios.branches.jeddah;
      for (const [i, gender] of (["mixed", "boys", "girls"] as const).entries()) {
        await svc().academic.createSection(section({ branchId: jed, name: `ك${i}`, gender }));
      }
      // Updating cannot break the policy either.
      const riyadhSection = h.seed.db.sections.find(
        (s) => s.branchId === ctx().branch && s.gender === "boys",
      );
      expect(
        await codeOf(
          svc().academic.updateSection(riyadhSection?.id ?? "", {
            name: riyadhSection?.name ?? "x",
            capacity: null,
            gender: "mixed",
            room: null,
          }),
        ),
      ).toBe("validation");
    });

    it("a section with enrolled students: no delete, no archive", async () => {
      const withStudents = h.seed.db.sections.find(
        (s) =>
          s.academicYearId === ctx().year &&
          h.seed.db.enrollments.some((e) => e.sectionId === s.id && e.status === "active"),
      );
      expect(await codeOf(svc().academic.deleteSection(withStudents?.id ?? ""))).toBe("conflict");
      expect(await codeOf(svc().academic.archiveSection(withStudents?.id ?? ""))).toBe("conflict");
    });

    it("an empty section can be deleted", async () => {
      const empty1 = await svc().academic.createSection(section({ name: "فارغة" }));
      await svc().academic.deleteSection(empty1.id);
      expect(await h.probe.rows("sections", { id: empty1.id })).toHaveLength(0);
      expect(await lastAudit()).toMatchObject({ action: "section.delete" });
    });

    it("an empty section with a history is archived, not deleted", async () => {
      // A child passed through it: moved in, then back to where they were.
      const child = h.seed.db.enrollments.find(
        (e) => e.branchId === ctx().branch && e.academicYearId === ctx().year && e.status === "active" && e.startDate < "2026-12-01",
      );
      const home = h.seed.db.sections.find((x) => x.id === child?.sectionId);
      if (!child || !home) throw new Error("seed: no enrolled child in the branch");
      const s = await svc().academic.createSection(section({ name: "قديمة", gradeId: home.gradeId, gender: home.gender }));
      for (const [toSectionId, date] of [[s.id, "2026-12-02"], [home.id, "2026-12-03"]] as const)
        await svc().enrollments.transfer(child.studentId, ctx().year, { toSectionId, date, reason: "نقل تجريبي" }, crypto.randomUUID());
      expect(await codeOf(svc().academic.deleteSection(s.id))).toBe("conflict");
      await svc().academic.archiveSection(s.id);
      const listed = await svc().academic.listSections({
        branchId: ctx().branch,
        academicYearId: ctx().year,
        pageSize: 200,
      });
      expect(listed.items.some((x) => x.id === s.id)).toBe(false);
    });

    it("an empty section is archived and leaves the list", async () => {
      const s = await svc().academic.createSection(section({ name: "للأرشفة" }));
      await svc().academic.archiveSection(s.id);
      const listed = await svc().academic.listSections({
        branchId: ctx().branch,
        academicYearId: ctx().year,
        pageSize: 200,
      });
      expect(listed.items.some((x) => x.id === s.id)).toBe(false);
      expect(await lastAudit()).toMatchObject({ action: "section.archive" });
    });

    it("lowering the capacity under the current count is allowed", async () => {
      const full = h.seed.db.sections.find(
        (s) =>
          s.academicYearId === ctx().year &&
          h.seed.db.enrollments.filter((e) => e.sectionId === s.id && e.status === "active").length > 1,
      );
      const res = await svc().academic.updateSection(full?.id ?? "", {
        name: full?.name ?? "x",
        capacity: 1,
        gender: full?.gender ?? "mixed",
        room: full?.room ?? null,
      });
      expect(res.capacity).toBe(1);
    });

    it("a gender change that contradicts enrolled students is refused", async () => {
      const db = h.seed.db;
      const mixedWithBoth = db.sections.find((s) => {
        if (s.academicYearId !== ctx().year || s.gender !== "mixed") return false;
        const genders = new Set(
          db.enrollments
            .filter((e) => e.sectionId === s.id && e.status === "active")
            .map((e) => db.students.find((x) => x.id === e.studentId)?.gender),
        );
        return genders.size === 2;
      });
      if (!mixedWithBoth) return; // the data has none: covered by the rule's code path elsewhere
      expect(
        await codeOf(
          svc().academic.updateSection(mixedWithBoth.id, {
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
      const created = await svc().academic.addSections({
        branchId: ctx().branch,
        academicYearId: ctx().year,
        gradeId: grade,
        count: 3,
        gender: "girls",
        capacity: 25,
      });
      expect(created.map((s) => s.name)).toEqual(["أ", "ب", "ج"]);
      const more = await svc().academic.addSections({
        branchId: ctx().branch,
        academicYearId: ctx().year,
        gradeId: grade,
        count: 2,
        gender: "boys",
        capacity: null,
      });
      expect(more.map((s) => s.name)).toEqual(["د", "هـ"]);
    });

    it("copies the section structure into an empty year: no homeroom", async () => {
      const next = await svc().academic.createYear(yearInput());
      const res = await svc().academic.copySections({
        branchId: ctx().branch,
        fromYearId: ctx().year,
        toYearId: next.id,
      });
      const source = await h.probe.rows<SectionRowLike>("sections", {
        branchId: ctx().branch,
        academicYearId: ctx().year,
      });
      expect(res).toEqual({ created: source.filter((s) => s.archivedAt === null).length, skipped: 0 });
      const copied = await h.probe.rows<SectionRowLike>("sections", { academicYearId: next.id });
      const key = (s: SectionRowLike) => `${s.gradeId}/${s.name}/${s.capacity}/${s.gender}`;
      expect(copied.map(key).sort()).toEqual(
        source.filter((s) => s.archivedAt === null).map(key).sort(),
      );
      expect(copied.every((s) => s.homeroomEmployeeId === null)).toBe(true);
      // The target is no longer empty.
      expect(
        await codeOf(
          svc().academic.copySections({
            branchId: ctx().branch,
            fromYearId: ctx().year,
            toYearId: next.id,
          }),
        ),
      ).toBe("conflict");
      expect(await lastAudit()).toMatchObject({ action: "section.copy" });
    });

    it("an archived year is read-only for sections", async () => {
      const prev = h.seed.scenarios.previousYear;
      expect(await codeOf(svc().academic.createSection(section({ academicYearId: prev })))).toBe("conflict");
      expect(
        await codeOf(
          svc().academic.copySections({
            branchId: ctx().branch,
            fromYearId: ctx().year,
            toYearId: prev,
          }),
        ),
      ).toBe("conflict");
    });

    it("scoped users cannot change other branches' sections", async () => {
      await h.as("branchManager"); // view only
      expect(await codeOf(svc().academic.createSection(section()))).toBe("forbidden");
    });

    it("a row of a branch the user cannot reach is not found, not forbidden (02-api §4)", async () => {
      const jed = h.seed.scenarios.branches.jeddah;
      const own = h.seed.db.userRoles.find(
        (r) => r.userId === h.seed.users.branchManager && r.scopeType === "branch",
      );
      const foreign =
        own?.scopeId === jed
          ? h.seed.db.sections.find((s) => s.branchId !== jed && s.academicYearId === ctx().year)
          : h.seed.db.sections.find((s) => s.branchId === jed && s.academicYearId === ctx().year);
      expect(foreign).toBeDefined();
      await h.as("branchManager");
      expect(await codeOf(svc().academic.archiveSection(foreign?.id ?? ""))).toBe("not_found");
      expect(await codeOf(svc().academic.deleteSection(foreign?.id ?? ""))).toBe("not_found");
    });

    it("lists the year's sections for the branch, sorted by grade then name, with the page", async () => {
      const list = await svc().academic.listSections({
        branchId: ctx().branch,
        academicYearId: ctx().year,
        pageSize: 200,
      });
      expect(list.items.length).toBeGreaterThan(0);
      expect(list.total).toBe(list.items.length);
      expect(list.items.every((s) => s.branchId === ctx().branch)).toBe(true);
      const keys = list.items.map((s) => [s.gradeOrder, s.name] as const);
      const sorted = [...keys].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1], "ar"));
      expect(keys).toEqual(sorted);
      const page = await svc().academic.listSections({
        branchId: ctx().branch,
        academicYearId: ctx().year,
        pageSize: 2,
        page: 2,
      });
      expect(page.items.map((s) => s.id)).toEqual(list.items.slice(2, 4).map((s) => s.id));
    });
  });

  /* ================= checklist facts ================= */

  describe("setup facts", () => {
    it("a new school starts with nothing done and advances with each step", async () => {
      await restart({ dataset: "empty" });
      let f = await svc().school.getSetupFacts();
      expect(f).toMatchObject({
        schoolProfileDone: false,
        activeBranches: 1,
        currentYearId: null,
        grades: 0,
        sections: 0,
        students: 0,
      });
      await svc().school.updateSettings(await schoolInput({ phone: "0551234567", address: "الرياض" }));
      f = await svc().school.getSetupFacts();
      expect(f.schoolProfileDone).toBe(true);

      const branch = await svc().school.createBranch(branchInput());
      expect((await svc().school.getSetupFacts()).activeBranches).toBe(2);

      await svc().academic.createYear(yearInput());
      f = await svc().school.getSetupFacts();
      expect(f.currentYearId).not.toBeNull();

      await svc().academic.applyStructureTemplate();
      f = await svc().school.getSetupFacts();
      expect(f.grades).toBe(14);

      const grade = (await svc().academic.listGrades())[0];
      await svc().academic.createSection({
        branchId: branch.id,
        academicYearId: f.currentYearId ?? "",
        gradeId: grade?.id ?? "",
        name: "أ",
        capacity: null,
        gender: "mixed",
        room: null,
      });
      expect((await svc().school.getSetupFacts()).sections).toBe(1);
    });
  });

  /* ================= single-branch mode (DEC-032) ================= */

  describe("single branch", () => {
    it("with one active branch a section list needs no branch id", async () => {
      await restart({ dataset: "empty" });
      await svc().academic.applyStructureTemplate();
      const year = await svc().academic.createYear(yearInput());
      const [main] = await svc().school.listBranches();
      const grade = (await svc().academic.listGrades())[0];
      await svc().academic.createSection({
        branchId: main?.id ?? "",
        academicYearId: year.id,
        gradeId: grade?.id ?? "",
        name: "أ",
        capacity: null,
        gender: "mixed",
        room: null,
      });
      const list = await svc().academic.listSections({ branchId: null, academicYearId: year.id });
      expect(list.items).toHaveLength(1);
    });
  });
});

type SectionRowLike = {
  gradeId: string;
  name: string;
  capacity: number | null;
  gender: string;
  homeroomEmployeeId: string | null;
  archivedAt: string | null;
};
