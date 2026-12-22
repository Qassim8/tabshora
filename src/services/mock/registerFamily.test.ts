import { beforeEach, describe, expect, it } from "vitest";
import type {
  FamilyFeesInput,
  Id,
  RegisterFamilyInput,
  Section,
} from "@/shared/schemas";
import { splitFullName } from "@/shared/names";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import { SEED_NOW, SEED_TODAY, type Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import { createMockServices } from ".";

let seed: Seed;
let db: MockDb;
let actor: Id | null;
let svc: ReturnType<typeof createMockServices>;

beforeEach(() => {
  seed = resetDb();
  db = seed.db;
  svc = createMockServices({
    getDb: () => db,
    getActorId: () => actor,
    minDelay: 0,
    maxDelay: 0,
    now: () => new Date(SEED_NOW),
  });
  actor = seed.users.owner;
});

const year = () => seed.scenarios.currentYear;
const riyadh = () => seed.scenarios.branches.riyadh;

const rejection = async (p: Promise<unknown>): Promise<AppError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof AppError)) throw new Error("expected an AppError");
  return err;
};

/** A mixed section of the branch that has a price for every fee item it needs. */
const section = (): Section => {
  const s = db.sections.find(
    (x) =>
      x.branchId === riyadh() &&
      x.academicYearId === year() &&
      x.archivedAt === null &&
      x.gender !== "boys" &&
      db.priceListEntries.some((p) => p.gradeId === x.gradeId),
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

const NAMES = [
  ["ريم سالم عبدالله الزهراني", "2018-01-10"],
  ["دانة سالم عبدالله الزهراني", "2016-05-02"],
  ["لجين سالم عبدالله الزهراني", "2014-09-21"],
  ["مها سالم عبدالله الزهراني", "2013-03-03"],
  ["هيا سالم عبدالله الزهراني", "2012-12-12"],
  ["جود سالم عبدالله الزهراني", "2011-07-07"],
] as const;

/** Every priced item of the grade, for each child; the discount on or off. */
const feesFor = async (
  guardianId: Id | null,
  kids: ReturnType<typeof child>[],
  over: Partial<FamilyFeesInput> = {},
  apply = true,
): Promise<FamilyFeesInput> => {
  const draft = await svc.finance.previewFamilyFees({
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

const counts = () => ({
  students: db.students.length,
  guardians: db.guardians.length,
  families: db.familyAccounts.length,
  enrollments: db.enrollments.length,
  charges: db.charges.length,
  adjustments: db.chargeAdjustments.length,
  schedules: db.paymentSchedules.length,
  audit: db.auditLogs.length,
  sequence: db.studentSequence,
});

const netOf = (studentId: Id) =>
  db.charges
    .filter((c) => c.studentId === studentId && c.lifecycle === "active")
    .reduce(
      (sum, c) =>
        sum +
        c.amountMinor +
        db.chargeAdjustments
          .filter((a) => a.chargeId === c.id)
          .reduce((t, a) => t + a.amountMinor, 0),
      0,
    );
const grossOf = (studentId: Id) =>
  db.charges
    .filter((c) => c.studentId === studentId && c.lifecycle === "active")
    .reduce((sum, c) => sum + c.amountMinor, 0);

describe("registerFamily: the guardian and 1, 3 or 5 children at once", () => {
  it("one child: guardian, student, enrollment, family, fees and dates in one go", async () => {
    const res = await svc.students.registerFamily(await family(1));
    expect(res.replayed).toBe(false);
    expect(res.students).toHaveLength(1);
    const st = res.students[0];
    if (!st) throw new Error("no student");
    const links = db.studentGuardians.filter((l) => l.studentId === st.id);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ isPayer: true, isPrimaryContact: true });
    expect(db.familyAccounts.find((f) => f.guardianId === res.guardianId)?.id).toBe(
      res.familyAccountId,
    );
    expect(grossOf(st.id)).toBeGreaterThan(0);
    // No siblings: no discount.
    expect(netOf(st.id)).toBe(grossOf(st.id));
    const lines = db.paymentSchedules.find(
      (s) => s.familyAccountId === res.familyAccountId,
    )?.lines;
    expect(lines?.reduce((t, l) => t + l.amountMinor, 0)).toBe(netOf(st.id));
    const actions = db.auditLogs.map((l) => l.action);
    expect(actions.at(-1)).toBe("family.register");
    expect(actions).toContain("guardian.create");
  });

  it("three children: one guardian, one family, sibling discount on the 2nd and 3rd", async () => {
    const before = counts();
    const res = await svc.students.registerFamily(await family(3));
    expect(res.students).toHaveLength(3);
    expect(db.guardians.length).toBe(before.guardians + 1);
    expect(db.familyAccounts.length).toBe(before.families + 1);
    expect(db.studentSequence).toBe(before.sequence + 3);
    const [a, b, c] = res.students;
    if (!a || !b || !c) throw new Error("three students");
    // By enrollment order: the first pays in full, 10% off the second, 15% off the third.
    expect(netOf(a.id)).toBe(grossOf(a.id));
    expect(netOf(b.id)).toBeLessThan(grossOf(b.id));
    expect(netOf(c.id)).toBeLessThan(grossOf(c.id));
    const pct = (s: Id) => 1 - netOf(s) / grossOf(s);
    expect(pct(b.id)).toBeGreaterThan(0.01);
    expect(pct(c.id)).toBeGreaterThan(pct(b.id));
    const reasons = db.chargeAdjustments.map((x) => x.reason).join("|");
    expect(reasons).toMatch(/الأخ الثاني/);
    expect(reasons).toMatch(/الأخ الثالث/);
  });

  it("the payment dates cover the whole family's total after the discount", async () => {
    const res = await svc.students.registerFamily(await family(3));
    const total = res.students.reduce((t, s) => t + netOf(s.id), 0);
    const sched = db.paymentSchedules.filter(
      (s) => s.familyAccountId === res.familyAccountId,
    );
    expect(sched).toHaveLength(1);
    expect(sched[0]?.lines.reduce((t, l) => t + l.amountMinor, 0)).toBe(total);
    // And as the family sees it.
    const view = await svc.finance.getFamily(res.familyAccountId ?? "", year());
    expect(view.summaries[0]?.netMinor).toBe(total);
  });

  it("five children (and the service sets no limit: six work too)", async () => {
    expect((await svc.students.registerFamily(await family(5))).students).toHaveLength(5);
    const six = await family(6, { guardian: newGuardian("0507772222") }, false);
    six.children = six.children.map((c, i) => ({
      ...c,
      student: { ...c.student, familyName: "الغامدي", firstName: `ابن${i}x` },
    }));
    expect((await svc.students.registerFamily(six)).students).toHaveLength(6);
  });

  it("no fees: the family and children are saved, nothing is charged", async () => {
    const before = counts();
    const res = await svc.students.registerFamily(await family(2, {}, false));
    expect(res.familyAccountId).toBeNull();
    expect(db.charges.length).toBe(before.charges);
    expect(db.students.length).toBe(before.students + 2);
  });

  it("a guardian who already has children: the new child ranks after them", async () => {
    const dad = seed.scenarios.guardianWithThreeChildren;
    const kids = [child(NAMES[0][0], NAMES[0][1])];
    const draft = await svc.finance.previewFamilyFees({
      academicYearId: year(),
      guardianId: dad,
      children: kids.map((c) => ({
        sectionId: c.placement.sectionId,
        birthDate: c.student.birthDate,
      })),
    });
    expect(draft.earlierChildren).toHaveLength(3);
    expect(draft.children[0]?.siblingOrder).toBe(4);
    const res = await svc.students.registerFamily({
      idempotencyKey: crypto.randomUUID(),
      guardian: { mode: "existing", guardianId: dad },
      relation: "father",
      children: kids,
      fees: await feesFor(dad, kids),
    });
    expect(db.guardians.filter((g) => g.id === dad)).toHaveLength(1);
    const st = res.students[0];
    expect(st && netOf(st.id) < grossOf(st.id)).toBe(true);
    expect(
      db.chargeAdjustments.some((a) => /الثالث/.test(a.reason)),
    ).toBe(true);
  });
});

describe("registerFamily: sibling order policy", () => {
  const twoDiscounts = async (orderBy: "enrollment" | "age") => {
    db.school.financePolicy.siblingOrderBy = orderBy;
    // The younger child is typed first.
    const kids = [
      child("نورة سالم عبدالله الزهراني", "2019-01-01"),
      child("هند سالم عبدالله الزهراني", "2012-01-01"),
    ];
    const res = await svc.students.registerFamily({
      idempotencyKey: crypto.randomUUID(),
      guardian: newGuardian(),
      relation: "father",
      children: kids,
      fees: await feesFor(null, kids),
    });
    const [young, old] = res.students;
    if (!young || !old) throw new Error("two");
    return {
      youngDiscounted: netOf(young.id) < grossOf(young.id),
      oldDiscounted: netOf(old.id) < grossOf(old.id),
    };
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
    db.school.financePolicy.siblingOrderBy = "age";
    const dad = seed.scenarios.guardianWithThreeChildren;
    const draft = await svc.finance.previewFamilyFees({
      academicYearId: year(),
      guardianId: dad,
      children: [{ sectionId: section().id, birthDate: "2001-01-01" }],
    });
    // A new eldest child moves every earlier child down the age order.
    expect(draft.children[0]?.siblingOrder).toBe(1);
    expect(draft.earlierChildren.map((e) => e.siblingOrder).sort()).toEqual([2, 3, 4]);
  });
});

describe("registerFamily: all or nothing", () => {
  it("a failure on the 2nd child leaves nothing at all", async () => {
    const input = await family(3);
    // Same name and birth date as an existing student, not confirmed.
    const existing = db.students[0];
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
    const before = counts();
    const err = await rejection(svc.students.registerFamily(input));
    expect(err.code).toBe("conflict");
    expect(counts()).toEqual(before);
  });

  it("a fees failure (dates over the total) saves nothing and points at the fees step", async () => {
    const kids = [child(NAMES[0][0], NAMES[0][1]), child(NAMES[1][0], NAMES[1][1])];
    const fees = await feesFor(null, kids, {
      scheduleLines: [
        { dueDate: SEED_TODAY, amountMinor: 999_999_999, label: "الدفعة" },
      ],
    });
    const before = counts();
    const err = await rejection(
      svc.students.registerFamily({
        idempotencyKey: crypto.randomUUID(),
        guardian: newGuardian(),
        relation: "father",
        children: kids,
        fees,
      }),
    );
    expect((err.details as { step?: string }).step).toBe("fees");
    expect(counts()).toEqual(before);
  });

  it("children in two branches are refused before anything is written", async () => {
    const other = db.sections.find(
      (s) =>
        s.branchId !== riyadh() &&
        s.academicYearId === year() &&
        s.archivedAt === null,
    );
    if (!other) throw new Error("no other branch section");
    const input = await family(2, {}, false);
    const second = input.children[1];
    if (!second) throw new Error("second");
    input.children[1] = {
      ...second,
      placement: { ...second.placement, sectionId: other.id },
    };
    const before = counts();
    expect((await rejection(svc.students.registerFamily(input))).code).toBe(
      "validation",
    );
    expect(counts()).toEqual(before);
  });

  it("the same idempotency key answers with the first result and writes nothing", async () => {
    const input = await family(2);
    const first = await svc.students.registerFamily(input);
    const after = counts();
    const again = await svc.students.registerFamily(input);
    expect(again.replayed).toBe(true);
    expect(again.students.map((s) => s.id)).toEqual(first.students.map((s) => s.id));
    expect(again.familyAccountId).toBe(first.familyAccountId);
    expect(counts()).toEqual(after);
  });

  it("a registered phone needs an explicit decision", async () => {
    const taken = db.guardians[0]?.phone;
    if (!taken) throw new Error("no guardian");
    const input = await family(1, { guardian: newGuardian(taken) }, false);
    const err = await rejection(svc.students.registerFamily(input));
    expect(err.code).toBe("conflict");
    const ok = await family(
      1,
      {
        guardian: { ...newGuardian(taken), confirmDuplicatePhone: true },
      },
      false,
    );
    expect((await svc.students.registerFamily(ok)).students).toHaveLength(1);
  });
});

describe("registerFamily: who may", () => {
  it("fees need the fees right; without it nothing is saved", async () => {
    const input = await family(2);
    actor = seed.users.studentAffairs;
    const before = counts();
    expect((await rejection(svc.students.registerFamily(input))).code).toBe(
      "forbidden",
    );
    expect(counts()).toEqual(before);
  });

  it("without the right to grant discounts, asking for one is refused whole", async () => {
    const input = await family(2);
    db.school.financePolicy.discountGrantRoles = [];
    const before = counts();
    expect((await rejection(svc.students.registerFamily(input))).code).toBe(
      "forbidden",
    );
    expect(counts()).toEqual(before);
    // Without asking for the discount the registration goes through.
    const plain = await family(2, {
      fees: await feesFor(null, input.children.map((c) => ({ ...c })) as ReturnType<typeof child>[], {}, false),
    });
    expect((await svc.students.registerFamily(plain)).students).toHaveLength(2);
  });
});
