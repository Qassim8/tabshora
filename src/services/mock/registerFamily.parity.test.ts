/**
 * Registering a family (DEC-042): the guardian and 1, 3 or 5 children at once,
 * their fees with the sibling discount over the whole family, and the payment
 * dates, all or nothing. Runs on the mock and on the real server through the
 * parity harness; what is read back goes through `probe` and the fees preview.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FamilyFeesInput, Id, RegisterFamilyInput, Section } from "@/shared/schemas";
import { splitFullName } from "@/shared/names";
import { AppError } from "@/shared/errors";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

const rejection = async (p: Promise<unknown>): Promise<AppError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof AppError)) throw new Error("expected an AppError");
  return err;
};

const NAMES = [
  ["ريم سالم عبدالله الزهراني", "2018-01-10"],
  ["دانة سالم عبدالله الزهراني", "2016-05-02"],
  ["لجين سالم عبدالله الزهراني", "2014-09-21"],
  ["مها سالم عبدالله الزهراني", "2013-03-03"],
  ["هيا سالم عبدالله الزهراني", "2012-12-12"],
  ["جود سالم عبدالله الزهراني", "2011-07-07"],
] as const;

type ChargeRow = { id: Id; studentId: Id | null; lifecycle: string; amountMinor: number };
type AdjustmentRow = { chargeId: Id; amountMinor: number; reason: string };

describe.each(parityTargets)("registerFamily (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const year = () => h.seed.scenarios.currentYear;
  const riyadh = () => h.seed.scenarios.branches.riyadh;

  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  /** A mixed section of the branch that has a price for every fee item it needs. */
  const section = (): Section => {
    const s = h.seed.db.sections.find(
      (x) =>
        x.branchId === riyadh() &&
        x.academicYearId === year() &&
        x.archivedAt === null &&
        x.gender !== "boys" &&
        h.seed.db.priceListEntries.some((p) => p.gradeId === x.gradeId),
    );
    if (!s) throw new Error("no section");
    return s;
  };

  const child = (name: string, birthDate: string, sectionId = section().id) => ({
    student: {
      ...splitFullName(name),
      gender: "female" as const,
      birthDate,
      phone: null,
      photoAttachmentId: null,
      notes: null,
    },
    placement: { academicYearId: year(), sectionId, startDate: SEED_TODAY },
  });

  const newGuardian = (phone = "0507771111") => ({
    mode: "new" as const,
    confirmDuplicatePhone: false,
    data: {
      fullName: "سالم عبدالله الزهراني",
      phone,
      altPhone: null,
      email: null,
      address: null,
      preferredContact: "whatsapp" as const,
    },
  });

  /** Every priced item of the grade, for each child; the discount on or off. */
  const feesFor = async (
    guardianId: Id | null,
    kids: { placement: { sectionId: Id }; student: { birthDate: string } }[],
    over: Partial<FamilyFeesInput> = {},
    apply = true,
  ): Promise<FamilyFeesInput> => {
    const draft = await svc().finance.previewFamilyFees({
      academicYearId: year(),
      guardianId,
      children: kids.map((c) => ({
        sectionId: c.placement.sectionId,
        birthDate: c.student.birthDate,
      })),
    });
    return {
      children: draft.children.map((c) => ({
        items: c.items
          .filter((i) => i.priceMinor !== null)
          .map((i) => ({ feeItemId: i.feeItemId, amountMinor: i.priceMinor ?? 0 })),
        applySiblingDiscount: apply,
      })),
      schedule: "default",
      scheduleLines: null,
      ...over,
    };
  };

  const family = async (
    count: number,
    over: Partial<RegisterFamilyInput> = {},
    fees = true,
  ): Promise<RegisterFamilyInput> => {
    const kids = NAMES.slice(0, count).map(([n, b]) => child(n, b));
    return {
      idempotencyKey: crypto.randomUUID(),
      guardian: newGuardian(),
      relation: "father",
      children: kids,
      fees: fees ? await feesFor(null, kids) : null,
      ...over,
    };
  };

  const TABLES = [
    "students",
    "guardians",
    "familyAccounts",
    "enrollments",
    "charges",
    "chargeAdjustments",
    "paymentSchedules",
    "auditLogs",
  ] as const;
  const counts = async () => {
    const out: Record<string, number> = {};
    for (const t of TABLES) out[t] = (await h.probe.rows(t)).length;
    return out;
  };

  /** What a student is charged: gross, and net of the discounts. */
  const money = async (studentId: Id) => {
    const charges = (await h.probe.rows<ChargeRow>("charges", { studentId })).filter(
      (c) => c.lifecycle === "active",
    );
    const adjustments = await h.probe.rows<AdjustmentRow>("chargeAdjustments");
    const gross = charges.reduce((s, c) => s + c.amountMinor, 0);
    const net = charges.reduce(
      (s, c) =>
        s +
        c.amountMinor +
        adjustments.filter((a) => a.chargeId === c.id).reduce((t, a) => t + a.amountMinor, 0),
      0,
    );
    return { gross, net };
  };

  /** The family's dates and totals as the fees step shows them for a next registration. */
  const familyDates = async (guardianId: Id) =>
    (
      await svc().finance.previewFamilyFees({
        academicYearId: year(),
        guardianId,
        children: [{ sectionId: section().id, birthDate: "2015-01-01" }],
      })
    ).familySchedule;

  describe("the guardian and 1, 3 or 5 children at once", () => {
    it("one child: guardian, student, enrollment, family, fees and dates in one go", async () => {
      const res = await svc().students.registerFamily(await family(1));
      expect(res.replayed).toBe(false);
      expect(res.students).toHaveLength(1);
      const st = res.students[0];
      if (!st) throw new Error("no student");
      const links = await h.probe.rows<{ isPayer: boolean; isPrimaryContact: boolean }>(
        "studentGuardians",
        { studentId: st.id },
      );
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({ isPayer: true, isPrimaryContact: true });
      const fam = await h.probe.rows<{ id: Id }>("familyAccounts", { guardianId: res.guardianId });
      expect(fam[0]?.id).toBe(res.familyAccountId);
      const m = await money(st.id);
      expect(m.gross).toBeGreaterThan(0);
      // No siblings: no discount.
      expect(m.net).toBe(m.gross);
      const dates = await familyDates(res.guardianId);
      expect(dates?.lines.reduce((t, l) => t + l.amountMinor, 0)).toBe(m.net);
      const actions = (await h.probe.rows<{ action: string }>("auditLogs")).map((l) => l.action);
      expect(actions.at(-1)).toBe("family.register");
      expect(actions).toContain("guardian.create");
      expect(actions).toContain("student.fees");
    });

    it("three children: one guardian, one family, sibling discount on the 2nd and 3rd", async () => {
      const before = await counts();
      const res = await svc().students.registerFamily(await family(3));
      expect(res.students).toHaveLength(3);
      const after = await counts();
      expect(after.guardians).toBe((before.guardians ?? 0) + 1);
      expect(after.familyAccounts).toBe((before.familyAccounts ?? 0) + 1);
      expect(after.students).toBe((before.students ?? 0) + 3);
      const [a, b, c] = res.students;
      if (!a || !b || !c) throw new Error("three students");
      // By enrollment order: the first pays in full, a part off the second, more off the third.
      const [ma, mb, mc] = [await money(a.id), await money(b.id), await money(c.id)];
      expect(ma.net).toBe(ma.gross);
      expect(mb.net).toBeLessThan(mb.gross);
      expect(mc.net).toBeLessThan(mc.gross);
      const pct = (m: { gross: number; net: number }) => 1 - m.net / m.gross;
      expect(pct(mb)).toBeGreaterThan(0.01);
      expect(pct(mc)).toBeGreaterThan(pct(mb));
      const reasons = (await h.probe.rows<AdjustmentRow>("chargeAdjustments"))
        .map((x) => x.reason)
        .join("|");
      expect(reasons).toMatch(/الأخ الثاني/);
      expect(reasons).toMatch(/الأخ الثالث/);
    });

    it("the payment dates cover the whole family's total after the discount", async () => {
      const res = await svc().students.registerFamily(await family(3));
      let total = 0;
      for (const s of res.students) total += (await money(s.id)).net;
      const schedules = await h.probe.rows("paymentSchedules", {
        familyAccountId: res.familyAccountId,
      });
      expect(schedules).toHaveLength(1);
      const dates = await familyDates(res.guardianId);
      expect(dates?.lines.reduce((t, l) => t + l.amountMinor, 0)).toBe(total);
      // And the total as the fees step sees the family.
      expect(dates?.netMinor).toBe(total);
    });

    it("five children (and the service sets no limit: six work too)", async () => {
      expect((await svc().students.registerFamily(await family(5))).students).toHaveLength(5);
      const six = await family(6, { guardian: newGuardian("0507772222") }, false);
      six.children = six.children.map((c, i) => ({
        ...c,
        student: { ...c.student, familyName: "الغامدي", firstName: `ابن${i}x` },
      }));
      expect((await svc().students.registerFamily(six)).students).toHaveLength(6);
    });

    it("no fees: the family and children are saved, nothing is charged", async () => {
      const before = await counts();
      const res = await svc().students.registerFamily(await family(2, {}, false));
      expect(res.familyAccountId).toBeNull();
      const after = await counts();
      expect(after.charges).toBe(before.charges);
      expect(after.students).toBe((before.students ?? 0) + 2);
    });

    it("a guardian who already has children: the new child ranks after them", async () => {
      const dad = h.seed.scenarios.guardianWithThreeChildren;
      const kids = [child(NAMES[0][0], NAMES[0][1])];
      const draft = await svc().finance.previewFamilyFees({
        academicYearId: year(),
        guardianId: dad,
        children: kids.map((c) => ({
          sectionId: c.placement.sectionId,
          birthDate: c.student.birthDate,
        })),
      });
      expect(draft.earlierChildren).toHaveLength(3);
      expect(draft.children[0]?.siblingOrder).toBe(4);
      const guardiansBefore = (await h.probe.rows("guardians")).length;
      const res = await svc().students.registerFamily({
        idempotencyKey: crypto.randomUUID(),
        guardian: { mode: "existing", guardianId: dad },
        relation: "father",
        children: kids,
        fees: await feesFor(dad, kids),
      });
      expect((await h.probe.rows("guardians")).length).toBe(guardiansBefore);
      const st = res.students[0];
      if (!st) throw new Error("no student");
      const m = await money(st.id);
      expect(m.net).toBeLessThan(m.gross);
      expect(
        (await h.probe.rows<AdjustmentRow>("chargeAdjustments")).some((a) => /الثالث/.test(a.reason)),
      ).toBe(true);
    });
  });

  describe("sibling order policy", () => {
    const twoDiscounts = async (orderBy: "enrollment" | "age") => {
      await h.arrange.financePolicy({ siblingOrderBy: orderBy });
      // The younger child is typed first.
      const kids = [
        child("نورة سالم عبدالله الزهراني", "2019-01-01"),
        child("هند سالم عبدالله الزهراني", "2012-01-01"),
      ];
      const res = await svc().students.registerFamily({
        idempotencyKey: crypto.randomUUID(),
        guardian: newGuardian(),
        relation: "father",
        children: kids,
        fees: await feesFor(null, kids),
      });
      const [young, old] = res.students;
      if (!young || !old) throw new Error("two");
      const [my, mo] = [await money(young.id), await money(old.id)];
      return { youngDiscounted: my.net < my.gross, oldDiscounted: mo.net < mo.gross };
    };

    it("by enrollment: the second registered gets the discount", async () => {
      expect(await twoDiscounts("enrollment")).toEqual({
        youngDiscounted: false,
        oldDiscounted: true,
      });
    });

    it("by age: the younger one is the second child", async () => {
      expect(await twoDiscounts("age")).toEqual({
        youngDiscounted: true,
        oldDiscounted: false,
      });
    });

    it("the preview says who is which, with the guardian's earlier children counted", async () => {
      await h.arrange.financePolicy({ siblingOrderBy: "age" });
      const draft = await svc().finance.previewFamilyFees({
        academicYearId: year(),
        guardianId: h.seed.scenarios.guardianWithThreeChildren,
        children: [{ sectionId: section().id, birthDate: "2001-01-01" }],
      });
      // A new eldest child moves every earlier child down the age order.
      expect(draft.children[0]?.siblingOrder).toBe(1);
      expect(draft.earlierChildren.map((e) => e.siblingOrder).sort()).toEqual([2, 3, 4]);
    });
  });

  describe("all or nothing", () => {
    it("a failure on the 2nd child leaves nothing at all", async () => {
      const input = await family(3);
      // Same name and birth date as an existing student, not confirmed.
      const existing = h.seed.db.students[0];
      if (!existing) throw new Error("no student");
      const second = input.children[1];
      if (!second) throw new Error("second");
      input.children[1] = {
        ...second,
        student: {
          ...second.student,
          firstName: existing.firstName,
          fatherName: existing.fatherName,
          grandfatherName: existing.grandfatherName,
          familyName: existing.familyName,
          birthDate: existing.birthDate,
        },
      };
      const before = await counts();
      const err = await rejection(svc().students.registerFamily(input));
      expect(err.code).toBe("conflict");
      expect(await counts()).toEqual(before);
    });

    it("a fees failure (dates over the total) saves nothing and points at the fees step", async () => {
      const kids = [child(NAMES[0][0], NAMES[0][1]), child(NAMES[1][0], NAMES[1][1])];
      const fees = await feesFor(null, kids, {
        scheduleLines: [{ dueDate: SEED_TODAY, amountMinor: 999_999_999, label: "الدفعة" }],
      });
      const before = await counts();
      const err = await rejection(
        svc().students.registerFamily({
          idempotencyKey: crypto.randomUUID(),
          guardian: newGuardian(),
          relation: "father",
          children: kids,
          fees,
        }),
      );
      expect((err.details as { step?: string }).step).toBe("fees");
      expect(await counts()).toEqual(before);
    });

    it("children in two branches are refused before anything is written", async () => {
      const other = h.seed.db.sections.find(
        (s) => s.branchId !== riyadh() && s.academicYearId === year() && s.archivedAt === null,
      );
      if (!other) throw new Error("no other branch section");
      const input = await family(2, {}, false);
      const second = input.children[1];
      if (!second) throw new Error("second");
      input.children[1] = { ...second, placement: { ...second.placement, sectionId: other.id } };
      const before = await counts();
      expect((await rejection(svc().students.registerFamily(input))).code).toBe("validation");
      expect(await counts()).toEqual(before);
    });

    it("the same idempotency key answers with the first result and writes nothing", async () => {
      const input = await family(2);
      const first = await svc().students.registerFamily(input);
      const after = await counts();
      const again = await svc().students.registerFamily(input);
      expect(again.replayed).toBe(true);
      expect(again.students.map((s) => s.id)).toEqual(first.students.map((s) => s.id));
      expect(again.familyAccountId).toBe(first.familyAccountId);
      expect(await counts()).toEqual(after);
    });

    it("a registered phone needs an explicit decision", async () => {
      const taken = h.seed.db.guardians[0]?.phone;
      if (!taken) throw new Error("no guardian");
      const input = await family(1, { guardian: newGuardian(taken) }, false);
      const err = await rejection(svc().students.registerFamily(input));
      expect(err.code).toBe("conflict");
      const ok = await family(
        1,
        { guardian: { ...newGuardian(taken), confirmDuplicatePhone: true } },
        false,
      );
      expect((await svc().students.registerFamily(ok)).students).toHaveLength(1);
    });
  });

  describe("who may", () => {
    it("fees need the fees right; without it nothing is saved", async () => {
      const input = await family(2);
      await h.as("studentAffairs");
      const before = await counts();
      expect((await rejection(svc().students.registerFamily(input))).code).toBe("forbidden");
      expect(await counts()).toEqual(before);
    });

    it("without the right to grant discounts, asking for one is refused whole", async () => {
      const input = await family(2);
      // A policy always names at least one role (the schema): leave out the one acting.
      await h.arrange.financePolicy({ discountGrantRoles: ["accountant"] });
      const before = await counts();
      expect((await rejection(svc().students.registerFamily(input))).code).toBe("forbidden");
      expect(await counts()).toEqual(before);
      // Without asking for the discount the registration goes through.
      const plain = await family(2, {
        fees: await feesFor(null, input.children, {}, false),
      });
      expect((await svc().students.registerFamily(plain)).students).toHaveLength(2);
    });
  });
});
