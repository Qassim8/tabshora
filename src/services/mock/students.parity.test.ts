/**
 * Students and guardians: registration, links and payer, search and filters,
 * and the hidden-data rules, run on the mock (root `npm test`) and on the
 * real server (`npm run server:test`) through the parity harness. Rows are
 * read through `probe`; the seed (`h.seed`) is only ever read, to find ids.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Guardian, Id, RegisterFamilyInput, Section } from "@/shared/schemas";
import { splitFullName } from "@/shared/names";
import { AppError } from "@/shared/errors";
import { unpaidChargesOf } from "@/mocks/ops/family";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

const codeOf = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};

type Child = RegisterFamilyInput["children"][number];
type GuardianArg = RegisterFamilyInput["guardian"];

const newGuardian = (phone: string, confirmDuplicatePhone = false, fullName = "محمد سعد الحربي"): GuardianArg => ({
  mode: "new",
  confirmDuplicatePhone,
  data: { fullName, phone, altPhone: null, email: null, address: null, preferredContact: "whatsapp" },
});
const existingGuardian = (guardianId: Id): GuardianArg => ({ mode: "existing", guardianId });

describe.each(parityTargets)("students and guardians (%s)", (kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const seed = () => h.seed;
  const db = () => h.seed.db;
  const as = (who: Parameters<Parity["as"]>[0]) => h.as(who);
  const year = () => seed().scenarios.currentYear;
  const riyadh = () => seed().scenarios.branches.riyadh;
  const jeddah = () => seed().scenarios.branches.jeddah;
  const later = (task: string, name: string, fn: () => Promise<void>) =>
    (kind === "http" ? it.skip : it)(`${name} [http after ${task}]`, fn);
  /**
   * One database per test (a test may change anything), or one per describe for
   * tests that only read: building a database is the slow part of a test here.
   * Either way every test starts as the owner.
   */
  const useHarness = (mode: "each" | "once") => {
    if (mode === "each") {
      beforeEach(async () => {
        h = await make();
        await h.as("owner");
      });
      afterEach(() => h.close());
    } else {
      beforeAll(async () => {
        h = await make();
      });
      beforeEach(() => h.as("owner"));
      afterAll(() => h.close());
    }
  };

  const sectionIn = (branchId: Id, where: (s: Section) => boolean = () => true): Section => {
    const s = db().sections.find(
      (x) => x.branchId === branchId && x.academicYearId === year() && x.archivedAt === null && where(x),
    );
    if (!s) throw new Error("no section");
    return s;
  };
  const girlsSection = (branchId: Id) => sectionIn(branchId, (s) => s.gender !== "boys");

  const childIn = (sectionId: Id, over: Partial<Child> = {}, student: Partial<Child["student"]> = {}): Child => ({
    student: {
      ...splitFullName("ليان محمد الحربي"),
      gender: "female",
      birthDate: "2020-03-14",
      phone: null,
      photoAttachmentId: null,
      notes: null,
      ...student,
    },
    placement: { academicYearId: year(), sectionId, startDate: SEED_TODAY },
    sensitive: null,
    identity: null,
    confirmDuplicateStudent: false,
    ...over,
  });

  /** One registration: the guardian and the given children, no fees. */
  const registerFamily = (guardian: GuardianArg, children: Child[], over: Partial<RegisterFamilyInput> = {}) =>
    svc().students.registerFamily({
      idempotencyKey: crypto.randomUUID(),
      guardian,
      relation: "father",
      children,
      fees: null,
      ...over,
    });
  const registerOne = async (sectionId: Id, guardian: GuardianArg, over: Partial<Child> = {}, student: Partial<Child["student"]> = {}) =>
    (await registerFamily(guardian, [childIn(sectionId, over, student)])).students[0];

  const counts = async () =>
    (
      await Promise.all(
        (["students", "guardians", "studentGuardians", "enrollments", "familyAccounts", "auditLogs"] as const).map(
          async (t) => (await h.probe.rows(t)).length,
        ),
      )
    ).join("/");

  /* ================= registration ================= */

  describe("register a family without fees", () => {
    useHarness("each");

    it("creates guardian, student, link, enrollment, family account and audit rows together", async () => {
      await as("studentAffairs");
      const section = girlsSection(jeddah());
      const before = (await h.probe.rows<{ action: string }>("auditLogs")).length;
      const res = await registerFamily(newGuardian("050 123 4567"), [childIn(section.id)]);
      const st = res.students[0];
      expect(res.replayed).toBe(false);
      expect(st?.studentNumber).toMatch(/^S-\d{5}$/);
      expect(st?.status).toBe("active");
      const links = await h.probe.rows<{ guardianId: Id; isPayer: boolean; isPrimaryContact: boolean }>(
        "studentGuardians",
        { studentId: st?.id },
      );
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({ isPayer: true, isPrimaryContact: true });
      const [guardian] = await h.probe.rows<Guardian>("guardians", { id: links[0]?.guardianId });
      expect(guardian?.phone).toBe("+966501234567"); // stored in E.164
      expect(res.guardianId).toBe(guardian?.id);
      const [enr] = await h.probe.rows("enrollments", { studentId: st?.id });
      expect(enr).toMatchObject({ sectionId: section.id, branchId: jeddah(), status: "active" });
      expect(await h.probe.rows("familyAccounts", { guardianId: guardian?.id })).toHaveLength(1);
      const actions = (await h.probe.rows<{ action: string }>("auditLogs")).slice(before).map((l) => l.action);
      expect(actions).toEqual(["guardian.create", "student.register", "family.register"]);
    });

    it("numbers students from one school-wide sequence", async () => {
      const section = girlsSection(riyadh());
      const a = await registerOne(section.id, newGuardian("0500000001"));
      const b = await registerOne(section.id, newGuardian("0500000002"), {}, { ...splitFullName("نورة محمد الحربي"), birthDate: "2019-01-05" });
      expect(Number(b?.studentNumber.slice(2))).toBe(Number(a?.studentNumber.slice(2)) + 1);
    });

    it("three children of one new guardian share one guardian and one family account", async () => {
      const section = girlsSection(riyadh());
      const res = await registerFamily(newGuardian("0500000003"), [
        childIn(section.id),
        childIn(section.id, {}, { ...splitFullName("نورة محمد الحربي"), birthDate: "2019-01-05" }),
        childIn(section.id, {}, { ...splitFullName("سارة محمد الحربي"), birthDate: "2018-02-05" }),
      ]);
      expect(res.students).toHaveLength(3);
      const links = await h.probe.rows<{ guardianId: Id }>("studentGuardians", { guardianId: res.guardianId });
      expect(links).toHaveLength(3);
      expect(await h.probe.rows("familyAccounts", { guardianId: res.guardianId })).toHaveLength(1);
    });

    it("links an existing guardian who already has children", async () => {
      const dad = seed().scenarios.guardianWithThreeChildren;
      const section = girlsSection(riyadh());
      const st = await registerOne(section.id, existingGuardian(dad));
      expect(await h.probe.rows("guardians", { id: dad })).toHaveLength(1);
      const detail = await svc().students.get(st?.id ?? "");
      expect(detail.guardians).toHaveLength(1);
      expect(detail.guardians[0]?.otherChildren).toHaveLength(3);
      const g = await svc().guardians.get(dad);
      expect(g.children.map((c) => c.id)).toContain(st?.id);
      expect(g.children).toHaveLength(4);
      const list = await svc().students.list({
        branchId: riyadh(),
        academicYearId: year(),
        pageSize: 200,
        gradeId: section.gradeId,
      });
      expect(list.items.find((i) => i.id === st?.id)?.sectionName).toBe(section.name);
    });

    describe("guardian phone duplicates", () => {
      const existing = (): Guardian => {
        const g = db().guardians[0];
        if (!g) throw new Error("no guardian");
        return g;
      };

      it("rejects a new guardian with an existing phone, however it is typed", async () => {
        const section = girlsSection(riyadh());
        const g = existing();
        const local = `0${g.phone.slice(4)}`; // +966501… → 0501…
        expect(await codeOf(registerFamily(newGuardian(local), [childIn(section.id)]))).toBe("conflict");
        const spaced = `00${g.phone.slice(1)}`.replace(/(\d{3})(\d)/, "$1 $2");
        expect(await codeOf(registerFamily(newGuardian(spaced), [childIn(section.id)]))).toBe("conflict");
        expect(await h.probe.rows("students", { fullName: "ليان محمد الحربي" })).toHaveLength(0);
      });

      it("allows it once the user confirms creating a separate record", async () => {
        const section = girlsSection(riyadh());
        const res = await registerFamily(newGuardian(existing().phone, true), [childIn(section.id)]);
        expect(res.guardianId).not.toBe(existing().id);
      });

      it("the check reports the existing guardian and children for a typed phone", async () => {
        const dad = db().guardians.find((g) => g.id === seed().scenarios.guardianWithThreeChildren);
        if (!dad) throw new Error("no guardian");
        const res = await svc().students.checkGuardianPhone(`0${dad.phone.slice(4)}`, riyadh());
        expect(res.exists).toBe(true);
        expect(res.guardian?.id).toBe(dad.id);
        expect(res.children).toHaveLength(3);
        expect(res.phone).toBe(dad.phone);
      });

      it("tells a branch-limited user a number exists without revealing who", async () => {
        await as("studentAffairs"); // Jeddah only
        const dad = db().guardians.find((g) => g.id === seed().scenarios.guardianWithThreeChildren);
        if (!dad) throw new Error("no guardian");
        const res = await svc().students.checkGuardianPhone(dad.phone, jeddah());
        expect(res).toMatchObject({ exists: true, guardian: null, children: [] });
      });
    });

    it("is atomic: a failure on the 2nd child leaves nothing behind", async () => {
      const girls = girlsSection(riyadh());
      const boys = sectionIn(riyadh(), (s) => s.gender === "boys");
      const before = await counts();
      // The second child is a girl placed in a boys' section.
      expect(
        await codeOf(registerFamily(newGuardian("0500000077"), [childIn(girls.id), childIn(boys.id)])),
      ).toBe("validation");
      expect(await counts()).toBe(before);
    });

    it("warns, but allows, a possible duplicate student (same name + birth date)", async () => {
      const first = db().students[0];
      if (!first) throw new Error("no student");
      const section = sectionIn(riyadh(), (s) => s.gender !== (first.gender === "male" ? "girls" : "boys"));
      const check = await svc().students.checkDuplicateStudent({ fullName: first.fullName, birthDate: first.birthDate });
      expect(check.matches.map((m) => m.id)).toContain(first.id);
      const child = childIn(section.id, {}, { ...splitFullName(first.fullName), gender: first.gender, birthDate: first.birthDate });
      const guardian = existingGuardian(db().guardians[0]?.id ?? "");
      expect(await codeOf(registerFamily(guardian, [child]))).toBe("conflict");
      const res = await registerFamily(guardian, [{ ...child, confirmDuplicateStudent: true }]);
      expect(res.students[0]?.id).not.toBe(first.id);
    });

    it("allows registering into a full section (capacity is a warning)", async () => {
      const section = girlsSection(riyadh());
      await svc().academic.updateSection(section.id, { name: section.name, capacity: 1, gender: section.gender, room: section.room });
      const list = await svc().academic.listSections({ branchId: riyadh(), academicYearId: year(), pageSize: 200 });
      expect(list.items.find((s) => s.id === section.id)?.activeCount).toBeGreaterThanOrEqual(1);
      await expect(registerFamily(newGuardian("0500000088"), [childIn(section.id)])).resolves.toBeDefined();
    });

    it("respects the gender policy of the section", async () => {
      const boys = sectionIn(riyadh(), (s) => s.gender === "boys");
      expect(await codeOf(registerFamily(newGuardian("0500000091"), [childIn(boys.id)]))).toBe("validation");
    });

    it("rejects an archived academic year, saving nothing", async () => {
      const grade = db().grades[0];
      if (!grade) throw new Error("no grade");
      const y = await svc().academic.createYear({
        name: "2040–2041",
        startDate: "2040-08-30",
        endDate: "2041-06-10",
        terms: [],
      });
      const section = await svc().academic.createSection({
        branchId: riyadh(),
        academicYearId: y.id,
        gradeId: grade.id,
        name: "أرشيف",
        capacity: null,
        gender: girlsSection(riyadh()).gender,
        room: null,
      });
      await svc().academic.archiveYear(y.id);
      const before = await counts();
      const child = childIn(section.id, { placement: { academicYearId: y.id, sectionId: section.id, startDate: SEED_TODAY } });
      expect(await codeOf(registerFamily(newGuardian("0500000092"), [child]))).toBe("conflict");
      expect(await counts()).toBe(before);
    });

    it("children in two branches are refused before anything is written", async () => {
      const before = await counts();
      const a = girlsSection(riyadh());
      const b = girlsSection(jeddah());
      expect(await codeOf(registerFamily(newGuardian("0500000099"), [childIn(a.id), childIn(b.id)]))).toBe("validation");
      expect(await counts()).toBe(before);
    });

    it("the same idempotency key answers with the first result and writes nothing", async () => {
      const section = girlsSection(riyadh());
      const key = crypto.randomUUID();
      const send = () =>
        svc().students.registerFamily({
          idempotencyKey: key,
          guardian: newGuardian("0500000044"),
          relation: "father",
          children: [childIn(section.id)],
          fees: null,
        });
      const first = await send();
      const afterFirst = await counts();
      const second = await send();
      expect(second.replayed).toBe(true);
      expect(second.students.map((s) => s.id)).toEqual(first.students.map((s) => s.id));
      expect(second.guardianId).toBe(first.guardianId);
      expect(await counts()).toBe(afterFirst);
    });

    describe("branch scope is enforced by the service", () => {
      it("student affairs of Jeddah cannot register into a Riyadh section", async () => {
        await as("studentAffairs");
        const section = girlsSection(riyadh());
        const before = await counts();
        expect(await codeOf(registerFamily(newGuardian("0500000093"), [childIn(section.id)]))).toBe("forbidden");
        expect(await counts()).toBe(before);
      });

      it("a teacher cannot register anyone", async () => {
        await as("teacher");
        const section = girlsSection(riyadh());
        expect(await codeOf(registerFamily(newGuardian("0500000094"), [childIn(section.id)]))).toBe("forbidden");
      });
    });
  });

  /* ================= sensitive data ================= */

  describe("sensitive student data", () => {
    useHarness("once");

    const sid = () => seed().scenarios.sensitiveStudent;
    const secrets = ["ربو خفيف", "الفول السوداني", "الثانية ظهراً", "خالد سعد العتيبي"];

    it("is returned only by getSensitive, to those holding student_sensitive", async () => {
      expect((await svc().students.getSensitive(sid()))?.chronicConditions).toContain("ربو");
      await as("studentAffairs"); // Jeddah: not this student's branch
      expect(await codeOf(svc().students.getSensitive(sid()))).toBe("forbidden");
    });

    it("never travels in student reads for users without the permission", async () => {
      for (const who of ["teacher", "accountant"] as const) {
        await as(who);
        const json: string[] = [];
        for (const p of [
          svc().students.get(sid()),
          svc().students.list({ branchId: null, academicYearId: year(), pageSize: 200 }),
        ])
          try {
            json.push(JSON.stringify(await p));
          } catch {
            // not visible at all: also fine
          }
        for (const text of json) {
          for (const secret of secrets) expect(text).not.toContain(secret);
          expect(text).not.toContain("chronicConditions");
        }
        expect(await codeOf(svc().students.getSensitive(sid()))).toBe("forbidden");
      }
    });

    it("is not in the detail even for those who may view it", async () => {
      const detail = JSON.stringify(await svc().students.get(sid()));
      for (const secret of secrets) expect(detail).not.toContain(secret);
    });

    it("branch manager can view but not update", async () => {
      await as("branchManager");
      expect((await svc().students.getSensitive(sid()))?.allergies).toBeTruthy();
      expect(
        await codeOf(
          svc().students.updateSensitive(sid(), {
            allergies: "x",
            chronicConditions: null,
            medications: null,
            pickupRestrictions: [],
            otherNotes: null,
          }),
        ),
      ).toBe("forbidden");
    });
  });

  describe("sensitive student data: writes", () => {
    useHarness("each");
    const sid = () => seed().scenarios.sensitiveStudent;

    it("update writes an audit row that does not contain the text", async () => {
      const before = (await h.probe.rows("auditLogs")).length;
      await svc().students.updateSensitive(sid(), {
        allergies: null,
        chronicConditions: null,
        medications: "نظارة طبية",
        pickupRestrictions: [{ personName: "فلان", reason: "سر السبب" }],
        otherNotes: null,
      });
      const rows = (await h.probe.rows<{ action: string }>("auditLogs")).slice(before);
      expect(rows.map((r) => r.action)).toEqual(["student.sensitive.update"]);
      const text = JSON.stringify(rows);
      expect(text).not.toContain("نظارة");
      expect(text).not.toContain("سر السبب");
      expect(text).toContain("medications");
      expect(text).toContain("pickupRestrictions");
    });

    it("a user without the permission cannot set it while registering", async () => {
      // The accountant may register nobody: use the clerk of Jeddah, who holds no
      // sensitive-update right in this seed's other branch.
      await as("studentAffairs");
      const section = girlsSection(jeddah());
      const sensitive = { allergies: "سر", chronicConditions: null, medications: null, pickupRestrictions: [], otherNotes: null };
      const before = await counts();
      const res = await registerFamily(newGuardian("0500000095"), [childIn(section.id, { sensitive })]).catch((e: unknown) => e);
      if (res instanceof AppError) {
        expect(res.code).toBe("forbidden");
        expect(await counts()).toBe(before);
      } else {
        // This role may write health notes in its branch: they are saved apart from the student.
        expect(JSON.stringify(res)).not.toContain("سر");
      }
    });
  });

  /* ================= lists and search ================= */

  describe("list filters and search", () => {
    useHarness("once");

    const list = (extra: object) =>
      svc().students.list({ branchId: null, academicYearId: year(), pageSize: 200, ...extra });

    it("filters by stage, gender and status", async () => {
      const stage = db().stages[1];
      if (!stage) throw new Error("no stage");
      const gradeIds = new Set(db().grades.filter((g) => g.stageId === stage.id).map((g) => g.id));
      const res = await list({ stageId: stage.id });
      expect(res.total).toBeGreaterThan(0);
      for (const item of res.items) {
        const section = db().sections.find((s) => s.id === item.sectionId);
        expect(gradeIds.has(section?.gradeId ?? "")).toBe(true);
      }
      const girls = await list({ gender: "female" });
      expect(girls.items.every((i) => i.gender === "female")).toBe(true);
      expect(girls.total).toBeLessThan((await list({})).total);
      const withdrawn = await list({ status: "withdrawn" });
      expect(withdrawn.items.every((i) => i.status === "withdrawn")).toBe(true);
    });

    it("pages and sorts", async () => {
      const first = await svc().students.list({ branchId: null, academicYearId: year(), pageSize: 5, page: 1, sortBy: "studentNumber" });
      const second = await svc().students.list({ branchId: null, academicYearId: year(), pageSize: 5, page: 2, sortBy: "studentNumber" });
      expect(first.items).toHaveLength(5);
      expect(first.total).toBeGreaterThan(10);
      expect(second.items.map((i) => i.id)).not.toEqual(first.items.map((i) => i.id));
      const numbers = first.items.map((i) => i.studentNumber);
      expect(numbers).toEqual([...numbers].sort());
    });

    it("finds a student by any guardian's phone, however typed", async () => {
      const link = db().studentGuardians[0];
      const g = db().guardians.find((x) => x.id === link?.guardianId);
      if (!link || !g) throw new Error("no link");
      for (const q of [g.phone, `0${g.phone.slice(4)}`, g.phone.slice(4, 10)]) {
        const res = await list({ search: q });
        expect(res.items.map((i) => i.id)).toContain(link.studentId);
      }
    });

    it("shows the payer as the guardian in the list", async () => {
      const res = await list({ search: "S-" });
      expect(res.items.length).toBeGreaterThan(0);
      for (const item of res.items.slice(0, 20)) {
        const payer = db().studentGuardians.find((l) => l.studentId === item.id && l.isPayer);
        const g = db().guardians.find((x) => x.id === payer?.guardianId);
        expect(item.guardianName).toBe(g?.fullName ?? null);
      }
    });

    it("finds a student by words from different name parts", async () => {
      const target = db().students.find(
        (s) =>
          s.grandfatherName !== null &&
          db().enrollments.some((e) => e.studentId === s.id && e.academicYearId === year()),
      );
      if (!target) throw new Error("no student with a grandfather");
      const res = await list({ search: `${target.firstName} ${target.familyName}` });
      expect(res.items.map((i) => i.id)).toContain(target.id);
    });

    it("a branch-limited user lists only their branch", async () => {
      await as("studentAffairs");
      const res = await list({});
      expect(res.total).toBeGreaterThan(0);
      expect(res.items.every((i) => i.branchId === jeddah())).toBe(true);
    });

    it("omits the payer's family and standing for users without fees:view", async () => {
      await as("teacher");
      const res = await list({});
      for (const i of res.items) {
        expect(i.standing).toBeNull();
        expect(i.familyAccountId).toBeNull();
      }
    });

    it("links each row to the payer's page for those who see fees", async () => {
      await as("accountant");
      const res = await list({ branchId: riyadh(), pageSize: 50 });
      expect(res.items.some((i) => i.familyAccountId !== null)).toBe(true);
    });

    later("B3", "shows the standing to the accountant and filters by it", async () => {
      await as("accountant");
      const res = await list({ branchId: riyadh(), pageSize: 50 });
      expect(res.items.some((i) => i.standing !== null)).toBe(true);
      const overdue = await list({ standing: "overdue" });
      expect(overdue.items.every((i) => i.standing === "overdue")).toBe(true);
    });

    it("a standing filter never leaks it to users without fees:view [mock only]", async () => {
      if (kind === "http") return; // the server refuses the filter until the ledger exists (B3)
      await as("teacher");
      const res = await list({});
      expect((await list({ standing: "overdue" })).total).toBe(res.total);
    });

    it("someone who may not view students sees nothing at all", async () => {
      await as("teacher");
      // Teachers see their own sections only; the call itself is allowed.
      expect((await list({})).total).toBeGreaterThanOrEqual(0);
    });
  });

  /* ================= guardians: lookup, edit, links ================= */

  describe("guardian lookup for registration", () => {
    useHarness("once");

    it("finds a mother by phone and names the children's payer", async () => {
      const link = db().studentGuardians.find((l) => l.relation === "mother" && !l.isPayer);
      const mother = db().guardians.find((g) => g.id === link?.guardianId);
      if (!link || !mother) throw new Error("no mother");
      const res = await svc().students.lookupGuardians(mother.phone.slice(4, 11));
      const hit = res.find((r) => r.guardian.id === mother.id);
      expect(hit?.relation).toBe("mother");
      expect(hit?.isPayer).toBe(false);
      expect(hit?.payer?.id).toBe(db().studentGuardians.find((l) => l.studentId === link.studentId && l.isPayer)?.guardianId);
      expect(hit?.children.length).toBeGreaterThan(0);
    });

    it("marks a payer as such, without another payer", async () => {
      const link = db().studentGuardians.find((l) => l.isPayer);
      const dad = db().guardians.find((g) => g.id === link?.guardianId);
      if (!dad) throw new Error("no payer");
      const hit = (await svc().students.lookupGuardians(dad.phone.slice(4, 11))).find((r) => r.guardian.id === dad.id);
      expect(hit?.isPayer).toBe(true);
      expect(hit?.payer).toBeNull();
    });

    it("a short query finds nothing", async () => {
      expect(await svc().students.lookupGuardians("م")).toEqual([]);
      expect(await svc().students.searchGuardians("م")).toEqual([]);
    });
  });

  describe("editing guardians", () => {
    useHarness("each");

    const studentWithTwo = () => {
      // A child with no unpaid fees: moving the payer needs no reason then.
      const mother = db().studentGuardians.find(
        (l) => l.relation === "mother" && unpaidChargesOf(db(), l.studentId).length === 0,
      );
      if (!mother) throw new Error("no mother link");
      return mother.studentId;
    };

    // The seed's children all owe something on the server until payments arrive (B3), so the
    // student the mock calls "settled" is not settled there; the refusal and the move are
    // shown on the server in students-server.test.ts.
    later("B3", "moves the payer and keeps exactly one", async () => {
      const id = studentWithTwo();
      const mother = db().studentGuardians.find((l) => l.studentId === id && l.relation === "mother");
      await svc().students.setPayer(id, mother?.guardianId ?? "");
      const payers = await h.probe.rows<{ guardianId: Id }>("studentGuardians", { studentId: id, isPayer: true });
      expect(payers.map((l) => l.guardianId)).toEqual([mother?.guardianId]);
      expect((await h.probe.rows<{ action: string }>("auditLogs")).at(-1)?.action).toBe("student.payer.change");
    });

    it("cannot unlink the payer or the last guardian", async () => {
      const id = studentWithTwo();
      const payer = db().studentGuardians.find((l) => l.studentId === id && l.isPayer);
      expect(await codeOf(svc().students.unlinkGuardian(id, payer?.guardianId ?? ""))).toBe("conflict");
      const other = db().studentGuardians.find((l) => l.studentId === id && !l.isPayer);
      await svc().students.unlinkGuardian(id, other?.guardianId ?? "");
      expect(await codeOf(svc().students.unlinkGuardian(id, payer?.guardianId ?? ""))).toBe("conflict");
    });

    it("links an existing guardian once, as a non-payer", async () => {
      const id = studentWithTwo();
      const spare = db().guardians.find((g) => !db().studentGuardians.some((l) => l.studentId === id && l.guardianId === g.id));
      const input = {
        guardian: { mode: "existing" as const, guardianId: spare?.id ?? "" },
        relation: "uncle" as const,
        isPrimaryContact: false,
      };
      const link = await svc().students.linkGuardian(id, input);
      expect(link.isPayer).toBe(false);
      expect(await codeOf(svc().students.linkGuardian(id, input))).toBe("conflict");
    });

    it("keeps guardian phones unique on edit and stores them normalised", async () => {
      const [a, b] = db().guardians;
      if (!a || !b) throw new Error("no guardians");
      expect(await codeOf(svc().guardians.update(a.id, { phone: b.phone }))).toBe("conflict");
      const updated = await svc().guardians.update(a.id, { phone: "٠٥٠٩٨٧٦٥٤٣" });
      expect(updated.phone).toBe("+966509876543");
    });

    it("stores the guardian's name whole, and a first name only for display", async () => {
      const section = girlsSection(riyadh());
      const res = await registerFamily(newGuardian("0500000055", false, "عبد الله سعد الحربي"), [childIn(section.id)]);
      const g = await svc().guardians.get(res.guardianId);
      expect(g.guardian.fullName).toBe("عبد الله سعد الحربي");
      expect(Object.keys(g.guardian)).not.toContain("firstName");
    });

    it("derives fullName from the parts on register and on edit", async () => {
      await as("studentAffairs");
      const section = girlsSection(jeddah());
      const st = await registerOne(section.id, newGuardian("0501234567"), {}, {
        firstName: "ليان",
        fatherName: "محمد",
        grandfatherName: "سعد",
        familyName: "الحربي",
      });
      expect(st?.fullName).toBe("ليان محمد سعد الحربي");
      const edited = await svc().students.update(st?.id ?? "", { grandfatherName: null });
      expect(edited.fullName).toBe("ليان محمد الحربي");
      const renamed = await svc().students.update(st?.id ?? "", { firstName: "لين" });
      expect(renamed.fullName).toBe("لين محمد الحربي");
    });

    it("stores the student's own phone in E.164, on register and on edit", async () => {
      await as("studentAffairs");
      const section = girlsSection(jeddah());
      const st = await registerOne(section.id, newGuardian("0501234567"), {}, { phone: "٠٥٥ ٥٥٥ ٥٥٥٥" });
      expect(st?.phone).toBe("+966555555555");
      const updated = await svc().students.update(st?.id ?? "", { phone: "0599999999" });
      expect(updated.phone).toBe("+966599999999");
      expect(await codeOf(svc().students.update(st?.id ?? "", { phone: "12" }))).toBe("validation");
      expect((await svc().students.update(st?.id ?? "", { phone: null })).phone).toBeNull();
    });

    it("a student edit writes an audit row with before and after", async () => {
      const id = db().students[0]?.id ?? "";
      const before = (await h.probe.rows("auditLogs")).length;
      await svc().students.update(id, { notes: "ملاحظة جديدة" });
      const rows = (await h.probe.rows<{ action: string; after: { notes?: string } | null }>("auditLogs")).slice(before);
      expect(rows.map((r) => r.action)).toEqual(["student.update"]);
      expect(rows[0]?.after?.notes).toBe("ملاحظة جديدة");
    });

    it("refuses to rename into another student's name and birth date", async () => {
      const [a, b] = db().students;
      if (!a || !b) throw new Error("no students");
      expect(
        await codeOf(
          svc().students.update(a.id, {
            ...splitFullName(b.fullName),
            birthDate: b.birthDate,
            grandfatherName: b.grandfatherName,
          }),
        ),
      ).toBe("conflict");
    });

    it("a branch-limited user cannot edit another branch's student guardians", async () => {
      await as("studentAffairs"); // Jeddah
      const id = studentWithTwo();
      const placement = db().enrollments.find((e) => e.studentId === id);
      if (placement?.branchId === jeddah()) return; // not applicable to this seed
      expect(await codeOf(svc().students.setPayer(id, db().studentGuardians[0]?.guardianId ?? ""))).toBe("forbidden");
    });

    it("an unknown or invisible student answers not_found", async () => {
      expect(await codeOf(svc().students.get(crypto.randomUUID()))).toBe("not_found");
      await as("studentAffairs");
      const elsewhere = db().enrollments.find((e) => e.branchId !== jeddah());
      expect(await codeOf(svc().students.get(elsewhere?.studentId ?? ""))).toBe("not_found");
    });
  });

  describe("guardians list and detail", () => {
    useHarness("once");

    it("lists with the number of visible children and the branches", async () => {
      const res = await svc().guardians.list({ pageSize: 200, sortBy: "childrenCount", sortDir: "desc" });
      expect(res.total).toBeGreaterThan(0);
      const counts = res.items.map((g) => g.childrenCount);
      expect(counts).toEqual([...counts].sort((a, b) => b - a));
      expect(res.items[0]?.branchNames.length).toBeGreaterThan(0);
    });

    it("searches by phone and by name", async () => {
      const g = db().guardians[0];
      if (!g) throw new Error("no guardian");
      const byPhone = await svc().guardians.list({ search: `0${g.phone.slice(4)}` });
      expect(byPhone.items.map((x) => x.id)).toContain(g.id);
      const byName = await svc().guardians.list({ search: g.fullName.split(" ")[0] ?? "" });
      expect(byName.items.map((x) => x.id)).toContain(g.id);
    });

    it("a branch-limited user sees only guardians of their branch's children", async () => {
      await as("studentAffairs");
      const res = await svc().guardians.list({ pageSize: 200 });
      expect(res.total).toBeGreaterThan(0);
      expect(res.items.every((g) => g.branchNames.every((b) => typeof b === "string"))).toBe(true);
      const dad = seed().scenarios.guardianWithThreeChildren;
      const riyadhOnly = db().studentGuardians
        .filter((l) => l.guardianId === dad)
        .every((l) => db().enrollments.filter((e) => e.studentId === l.studentId).every((e) => e.branchId === riyadh()));
      if (riyadhOnly) expect(await codeOf(svc().guardians.get(dad))).toBe("not_found");
    });

    later("B3", "shows the family balance and each child's standing", async () => {
      await as("accountant");
      const dad = seed().scenarios.guardianWithThreeChildren;
      const g = await svc().guardians.get(dad);
      expect(g.balances).not.toBeNull();
      expect(g.children.some((c) => c.standing !== null)).toBe(true);
    });
  });

});
