import { beforeEach, describe, expect, it } from "vitest";
import type {
  Guardian,
  Id,
  RegisterGuardianInput,
  RegisterStudentInput,
  Section,
} from "@/shared/schemas";
import { splitFullName } from "@/shared/names";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import { unpaidChargesOf } from "@/mocks/ops/family";
import { SEED_NOW, SEED_TODAY, type Seed } from "@/mocks/seed";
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

const rejection = async (p: Promise<unknown>): Promise<AppError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof AppError)) throw new Error("expected an AppError");
  return err;
};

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
  as("owner");
});

const sectionIn = (
  branchId: Id,
  where: (s: Section) => boolean = () => true,
): Section => {
  const s = db.sections.find(
    (x) =>
      x.branchId === branchId &&
      x.academicYearId === year() &&
      x.archivedAt === null &&
      where(x),
  );
  if (!s) throw new Error("no section");
  return s;
};

const newGuardian = (
  phone: string,
  over: Partial<RegisterGuardianInput> = {},
  confirmDuplicatePhone = false,
): RegisterGuardianInput => ({
  guardian: {
    mode: "new",
    confirmDuplicatePhone,
    data: {
      fullName: "محمد سعد الحربي",
      phone,
      altPhone: null,
      email: null,
      address: null,
      preferredContact: "whatsapp",
    },
  },
  relation: "father",
  isPayer: true,
  isPrimaryContact: false,
  ...over,
});

const existingGuardian = (
  guardianId: Id,
  over: Partial<RegisterGuardianInput> = {},
): RegisterGuardianInput => ({
  guardian: { mode: "existing", guardianId },
  relation: "father",
  isPayer: true,
  isPrimaryContact: false,
  ...over,
});

const registration = (
  sectionId: Id,
  guardians: RegisterGuardianInput[],
  over: Partial<RegisterStudentInput> = {},
): RegisterStudentInput => ({
  student: {
    ...splitFullName("ليان محمد الحربي"),
    gender: "female",
    birthDate: "2020-03-14",
    phone: null,
    photoAttachmentId: null,
    notes: null,
  },
  guardians,
  placement: { academicYearId: year(), sectionId, startDate: SEED_TODAY },
  ...over,
});

const jeddah = () => seed.scenarios.branches.jeddah;
const riyadh = () => seed.scenarios.branches.riyadh;

describe("register a student", () => {
  it("creates student, guardian, link, enrollment, fees and audit rows together", async () => {
    as("studentAffairs");
    const section = sectionIn(jeddah(), (s) => s.gender !== "boys");
    const before = db.auditLogs.length;
    const st = await svc.students.register(
      registration(section.id, [newGuardian("050 123 4567")]),
    );
    expect(st.studentNumber).toMatch(/^S-\d{5}$/);
    expect(st.status).toBe("active");
    const links = db.studentGuardians.filter((l) => l.studentId === st.id);
    expect(links).toHaveLength(1);
    expect(links[0]?.isPayer).toBe(true);
    expect(links[0]?.isPrimaryContact).toBe(true); // the payer is the contact
    const guardian = db.guardians.find((g) => g.id === links[0]?.guardianId);
    expect(guardian?.phone).toBe("+966501234567"); // stored in E.164
    const enr = db.enrollments.find((e) => e.studentId === st.id);
    expect(enr).toMatchObject({
      sectionId: section.id,
      branchId: jeddah(),
      status: "active",
    });
    // Fees come from the fees step afterwards (DEC-025); the family account exists.
    expect(db.charges.some((c) => c.studentId === st.id)).toBe(false);
    expect(
      db.familyAccounts.some((f) => f.guardianId === links[0]?.guardianId),
    ).toBe(true);
    expect(db.auditLogs.slice(before).map((l) => l.action)).toEqual([
      "guardian.create",
      "student.register",
    ]);
  });

  it("numbers students from one school-wide sequence", async () => {
    const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
    const a = await svc.students.register(
      registration(section.id, [newGuardian("0500000001")]),
    );
    const b = await svc.students.register(
      registration(section.id, [newGuardian("0500000002")], {
        student: {
          ...splitFullName("نورة محمد الحربي"),
          gender: "female",
          birthDate: "2019-01-05",
          phone: null,
          photoAttachmentId: null,
          notes: null,
        },
      }),
    );
    expect(Number(b.studentNumber.slice(2))).toBe(
      Number(a.studentNumber.slice(2)) + 1,
    );
  });

  it("links an existing guardian who already has children (§19)", async () => {
    const dad = seed.scenarios.guardianWithThreeChildren;
    const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
    const st = await svc.students.register(
      registration(section.id, [existingGuardian(dad)]),
    );
    expect(db.guardians.filter((g) => g.id === dad)).toHaveLength(1);
    const detail = await svc.students.get(st.id);
    expect(detail.guardians).toHaveLength(1);
    expect(detail.guardians[0]?.otherChildren).toHaveLength(3);
    const g = await svc.guardians.get(dad);
    expect(g.children.map((c) => c.id)).toContain(st.id);
    expect(g.children).toHaveLength(4);
    // …and the new student shows up in the right branch/grade list.
    const list = await svc.students.list({
      branchId: riyadh(),
      academicYearId: year(),
      pageSize: 200,
      gradeId: section.gradeId,
    });
    expect(list.items.find((i) => i.id === st.id)?.sectionName).toBe(
      section.name,
    );
  });

  describe("guardian phone duplicates (§5.2)", () => {
    const existing = (): Guardian => {
      const g = db.guardians[0];
      if (!g) throw new Error("no guardian");
      return g;
    };

    it("rejects a new guardian with an existing phone, however it is typed", async () => {
      const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
      const g = existing();
      const local = `0${g.phone.slice(4)}`; // +966501… → 0501…
      await expectCode(
        svc.students.register(registration(section.id, [newGuardian(local)])),
        "conflict",
      );
      await expectCode(
        svc.students.register(
          registration(section.id, [
            newGuardian(
              `00${g.phone.slice(1)}`.replace(/(\d{3})(\d)/, "$1 $2"),
            ),
          ]),
        ),
        "conflict",
      );
      expect(db.students.some((s) => s.fullName === "ليان محمد الحربي")).toBe(
        false,
      );
    });

    it("allows it once the user confirms creating a separate record", async () => {
      const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
      const st = await svc.students.register(
        registration(section.id, [newGuardian(existing().phone, {}, true)]),
      );
      const links = db.studentGuardians.filter((l) => l.studentId === st.id);
      expect(links[0]?.guardianId).not.toBe(existing().id);
    });

    it("check reports the existing guardian and children for a typed phone", async () => {
      const dad = db.guardians.find(
        (g) => g.id === seed.scenarios.guardianWithThreeChildren,
      );
      if (!dad) throw new Error("no guardian");
      const res = await svc.students.checkGuardianPhone(
        `0${dad.phone.slice(4)}`,
        riyadh(),
      );
      expect(res.exists).toBe(true);
      expect(res.guardian?.id).toBe(dad.id);
      expect(res.children).toHaveLength(3);
      expect(res.phone).toBe(dad.phone);
    });

    it("tells a branch-limited user a number exists without revealing who", async () => {
      as("studentAffairs"); // Jeddah only
      const dad = db.guardians.find(
        (g) => g.id === seed.scenarios.guardianWithThreeChildren,
      );
      if (!dad) throw new Error("no guardian");
      const res = await svc.students.checkGuardianPhone(dad.phone, jeddah());
      expect(res).toMatchObject({ exists: true, guardian: null, children: [] });
    });
  });

  it("needs exactly one payer", async () => {
    const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
    const [a, b] = db.guardians;
    if (!a || !b) throw new Error("no guardians");
    const none = registration(section.id, [
      existingGuardian(a.id, { isPayer: false }),
    ]);
    await expectCode(svc.students.register(none), "validation");
    const two = registration(section.id, [
      existingGuardian(a.id),
      existingGuardian(b.id, { relation: "mother" }),
    ]);
    await expectCode(svc.students.register(two), "validation");
    const ok = registration(section.id, [
      existingGuardian(a.id),
      existingGuardian(b.id, { relation: "mother", isPayer: false }),
    ]);
    const st = await svc.students.register(ok);
    expect(
      db.studentGuardians.filter((l) => l.studentId === st.id && l.isPayer),
    ).toHaveLength(1);
  });

  it("is atomic: a failure on the 2nd guardian leaves nothing behind", async () => {
    const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
    const counts = () => [
      db.students.length,
      db.guardians.length,
      db.studentGuardians.length,
      db.enrollments.length,
      db.charges.length,
      db.familyAccounts.length,
      db.studentSequence,
      db.auditLogs.length,
    ];
    const before = counts();
    await expectCode(
      svc.students.register(
        registration(section.id, [
          newGuardian("0500000077"),
          existingGuardian(crypto.randomUUID(), {
            isPayer: false,
            relation: "mother",
          }),
        ]),
      ),
      "not_found",
    );
    expect(counts()).toEqual(before);
  });

  it("warns, but allows, a possible duplicate student (same name + birth date)", async () => {
    const first = db.students[0];
    if (!first) throw new Error("no student");
    const section = sectionIn(
      riyadh(),
      (s) => s.gender !== (first.gender === "male" ? "girls" : "boys"),
    );
    const check = await svc.students.checkDuplicateStudent({
      fullName: first.fullName,
      birthDate: first.birthDate,
    });
    expect(check.matches.map((m) => m.id)).toContain(first.id);

    const input = registration(
      section.id,
      [existingGuardian(db.guardians[0]?.id ?? "")],
      {
        student: {
          ...splitFullName(first.fullName),
          gender: first.gender,
          birthDate: first.birthDate,
          phone: null,
          photoAttachmentId: null,
          notes: null,
        },
      },
    );
    await expectCode(svc.students.register(input), "conflict");
    const st = await svc.students.register({
      ...input,
      confirmDuplicateStudent: true,
    });
    expect(st.id).not.toBe(first.id);
  });

  it("allows registering into a full section (capacity is a warning)", async () => {
    const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
    section.capacity = 1;
    const list = await svc.academic.listSections({
      branchId: riyadh(),
      academicYearId: year(),
      pageSize: 200,
    });
    const item = list.items.find((s) => s.id === section.id);
    expect(item?.activeCount).toBeGreaterThanOrEqual(1);
    await expect(
      svc.students.register(
        registration(section.id, [newGuardian("0500000088")]),
      ),
    ).resolves.toBeDefined();
  });

  it("respects the gender policy of the section", async () => {
    const boys = sectionIn(riyadh(), (s) => s.gender === "boys");
    await expectCode(
      svc.students.register(registration(boys.id, [newGuardian("0500000091")])),
      "validation",
    );
  });

  it("rejects an archived academic year", async () => {
    const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
    const archived = db.academicYears.find((y) => y.id === year());
    if (!archived) throw new Error("no year");
    archived.archivedAt = SEED_NOW;
    const before = db.students.length;
    await expectCode(
      svc.students.register(
        registration(section.id, [newGuardian("0500000092")]),
      ),
      "conflict",
    );
    expect(db.students.length).toBe(before);
  });

  describe("branch scope is enforced by the service", () => {
    it("student affairs of Jeddah cannot register into a Riyadh section", async () => {
      as("studentAffairs");
      const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
      const before = db.students.length;
      await expectCode(
        svc.students.register(
          registration(section.id, [newGuardian("0500000093")]),
        ),
        "forbidden",
      );
      expect(db.students.length).toBe(before);
    });

    it("a teacher cannot register anyone", async () => {
      as("teacher");
      const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
      await expectCode(
        svc.students.register(
          registration(section.id, [newGuardian("0500000094")]),
        ),
        "forbidden",
      );
    });
  });
});

describe("sensitive student data", () => {
  const sid = () => seed.scenarios.sensitiveStudent;
  const secrets = [
    "ربو خفيف",
    "الفول السوداني",
    "الثانية ظهراً",
    "خالد سعد العتيبي",
  ];

  it("is returned only by getSensitive, to those holding student_sensitive", async () => {
    as("owner");
    const row = await svc.students.getSensitive(sid());
    expect(row?.chronicConditions).toContain("ربو");
    as("studentAffairs"); // Jeddah: not this student's branch
    await expectCode(svc.students.getSensitive(sid()), "forbidden");
  });

  it("never travels in student reads for users without the permission", async () => {
    for (const who of ["teacher", "accountant"] as const) {
      as(who);
      const json: string[] = [];
      try {
        json.push(JSON.stringify(await svc.students.get(sid())));
      } catch {
        // not visible at all: also fine
      }
      try {
        json.push(
          JSON.stringify(
            await svc.students.list({
              branchId: null,
              academicYearId: year(),
              pageSize: 200,
            }),
          ),
        );
      } catch {
        // idem
      }
      for (const text of json) {
        for (const secret of secrets) expect(text).not.toContain(secret);
        expect(text).not.toContain("chronicConditions");
      }
      await expectCode(svc.students.getSensitive(sid()), "forbidden");
    }
  });

  it("is not in the detail even for those who may view it", async () => {
    as("owner");
    const detail = JSON.stringify(await svc.students.get(sid()));
    for (const secret of secrets) expect(detail).not.toContain(secret);
  });

  it("branch manager can view but not update", async () => {
    as("branchManager");
    expect((await svc.students.getSensitive(sid()))?.allergies).toBeTruthy();
    await expectCode(
      svc.students.updateSensitive(sid(), {
        allergies: "x",
        chronicConditions: null,
        medications: null,
        pickupRestrictions: [],
        otherNotes: null,
      }),
      "forbidden",
    );
  });

  it("update writes an audit row that does not contain the text", async () => {
    as("owner");
    const before = db.auditLogs.length;
    await svc.students.updateSensitive(sid(), {
      allergies: null,
      chronicConditions: null,
      medications: "نظارة طبية",
      pickupRestrictions: [{ personName: "فلان", reason: "سر السبب" }],
      otherNotes: null,
    });
    const rows = db.auditLogs.slice(before);
    expect(rows.map((r) => r.action)).toEqual(["student.sensitive.update"]);
    expect(JSON.stringify(rows)).not.toContain("نظارة");
    expect(JSON.stringify(rows)).not.toContain("سر السبب");
    expect(JSON.stringify(rows)).toContain("medications");
    expect(JSON.stringify(rows)).toContain("pickupRestrictions");
  });

  it("a user without the permission cannot set it while registering", async () => {
    as("studentAffairs");
    // affairs hold update in Jeddah; remove it to prove the check is real
    db.permissions = db.permissions.filter(
      (p) => !(p.resource === "student_sensitive" && p.action === "update"),
    );
    const section = sectionIn(jeddah(), (s) => s.gender !== "boys");
    await expectCode(
      svc.students.register(
        registration(section.id, [newGuardian("0500000095")], {
          sensitive: {
            allergies: "سر",
            chronicConditions: null,
            medications: null,
            pickupRestrictions: [],
            otherNotes: null,
          },
        }),
      ),
      "forbidden",
    );
  });
});

describe("financial fields follow fees:view", () => {
  it("omits standing from the list for users without fees:view", async () => {
    as("teacher");
    const res = await svc.students.list({
      branchId: null,
      academicYearId: year(),
      pageSize: 50,
    });
    expect(res.items.length).toBeGreaterThan(0);
    expect(res.items.every((i) => i.standing === null)).toBe(true);
    expect(res.items.every((i) => i.familyAccountId === null)).toBe(true);
    // Filtering by standing must not leak it either.
    const filtered = await svc.students.list({
      branchId: null,
      academicYearId: year(),
      pageSize: 200,
      standing: "overdue",
    });
    expect(filtered.total).toBe(res.total);
  });

  it("includes it for the accountant", async () => {
    as("accountant");
    const res = await svc.students.list({
      branchId: riyadh(),
      academicYearId: year(),
      pageSize: 50,
    });
    expect(res.items.some((i) => i.standing !== null)).toBe(true);
    // Each row links to the payer's page (DEC-028).
    expect(res.items.some((i) => i.familyAccountId !== null)).toBe(true);
  });
});

describe("list filters and search", () => {
  const list = (extra: object) =>
    svc.students.list({
      branchId: null,
      academicYearId: year(),
      pageSize: 200,
      ...extra,
    });

  it("filters by stage, gender and status", async () => {
    const stage = db.stages[1];
    if (!stage) throw new Error("no stage");
    const gradeIds = new Set(
      db.grades.filter((g) => g.stageId === stage.id).map((g) => g.id),
    );
    const res = await list({ stageId: stage.id });
    expect(res.total).toBeGreaterThan(0);
    for (const item of res.items) {
      const section = db.sections.find((s) => s.id === item.sectionId);
      expect(gradeIds.has(section?.gradeId ?? "")).toBe(true);
    }
    const girls = await list({ gender: "female" });
    expect(girls.items.every((i) => i.gender === "female")).toBe(true);
    expect(girls.total).toBeLessThan((await list({})).total);
  });

  it("finds a student by any guardian's phone, however typed", async () => {
    const link = db.studentGuardians[0];
    const g = db.guardians.find((x) => x.id === link?.guardianId);
    if (!link || !g) throw new Error("no link");
    for (const q of [g.phone, `0${g.phone.slice(4)}`, g.phone.slice(4, 10)]) {
      const res = await list({ search: q });
      expect(res.items.map((i) => i.id)).toContain(link.studentId);
    }
  });

  it("shows the payer as the guardian in the list", async () => {
    const res = await list({ search: "S-" });
    for (const item of res.items.slice(0, 20)) {
      const payer = db.studentGuardians.find(
        (l) => l.studentId === item.id && l.isPayer,
      );
      const g = db.guardians.find((x) => x.id === payer?.guardianId);
      expect(item.guardianName).toBe(g?.fullName ?? null);
    }
  });
});

describe("editing guardians", () => {
  const studentWithTwo = () => {
    // A child with no unpaid fees: moving the payer needs no reason then.
    const mother = db.studentGuardians.find(
      (l) =>
        l.relation === "mother" &&
        unpaidChargesOf(db, l.studentId).length === 0,
    );
    if (!mother) throw new Error("no mother link");
    return mother.studentId;
  };

  it("moves the payer and keeps exactly one", async () => {
    const id = studentWithTwo();
    const mother = db.studentGuardians.find(
      (l) => l.studentId === id && l.relation === "mother",
    );
    await svc.students.setPayer(id, mother?.guardianId ?? "");
    const payers = db.studentGuardians.filter(
      (l) => l.studentId === id && l.isPayer,
    );
    expect(payers.map((l) => l.guardianId)).toEqual([mother?.guardianId]);
    expect(db.auditLogs.at(-1)?.action).toBe("student.payer.change");
  });

  it("cannot unlink the payer or the last guardian", async () => {
    const id = studentWithTwo();
    const payer = db.studentGuardians.find(
      (l) => l.studentId === id && l.isPayer,
    );
    await expectCode(
      svc.students.unlinkGuardian(id, payer?.guardianId ?? ""),
      "conflict",
    );
    const other = db.studentGuardians.find(
      (l) => l.studentId === id && !l.isPayer,
    );
    await svc.students.unlinkGuardian(id, other?.guardianId ?? "");
    await expectCode(
      svc.students.unlinkGuardian(id, payer?.guardianId ?? ""),
      "conflict",
    );
  });

  it("links an existing guardian once, as a non-payer", async () => {
    const id = studentWithTwo();
    const spare = db.guardians.find(
      (g) =>
        !db.studentGuardians.some(
          (l) => l.studentId === id && l.guardianId === g.id,
        ),
    );
    const link = await svc.students.linkGuardian(id, {
      guardian: { mode: "existing", guardianId: spare?.id ?? "" },
      relation: "uncle",
      isPrimaryContact: false,
    });
    expect(link.isPayer).toBe(false);
    await expectCode(
      svc.students.linkGuardian(id, {
        guardian: { mode: "existing", guardianId: spare?.id ?? "" },
        relation: "uncle",
        isPrimaryContact: false,
      }),
      "conflict",
    );
  });

  it("keeps guardian phones unique on edit and stores them normalised", async () => {
    const [a, b] = db.guardians;
    if (!a || !b) throw new Error("no guardians");
    await expectCode(
      svc.guardians.update(a.id, { phone: b.phone }),
      "conflict",
    );
    const updated = await svc.guardians.update(a.id, { phone: "٠٥٠٩٨٧٦٥٤٣" });
    expect(updated.phone).toBe("+966509876543");
  });

  it("derives fullName from the parts on register and on edit", async () => {
    as("studentAffairs");
    const section = sectionIn(jeddah(), (s) => s.gender !== "boys");
    const st = await svc.students.register(
      registration(section.id, [newGuardian("0501234567")], {
        student: {
          firstName: "ليان",
          fatherName: "محمد",
          grandfatherName: "سعد",
          familyName: "الحربي",
          gender: "female",
          birthDate: "2020-03-14",
          phone: null,
          photoAttachmentId: null,
          notes: null,
        },
      }),
    );
    expect(st.fullName).toBe("ليان محمد سعد الحربي");
    const edited = await svc.students.update(st.id, { grandfatherName: null });
    expect(edited.fullName).toBe("ليان محمد الحربي");
    const renamed = await svc.students.update(st.id, { firstName: "لين" });
    expect(renamed.fullName).toBe("لين محمد الحربي");
  });

  it("finds a student by words from different name parts", async () => {
    as("owner");
    const target = db.students.find(
      (s) =>
        s.grandfatherName !== null &&
        db.enrollments.some(
          (e) => e.studentId === s.id && e.academicYearId === year(),
        ),
    );
    if (!target) throw new Error("no student with a grandfather");
    const query = `${target.firstName} ${target.familyName}`;
    const result = await svc.students.list({
      branchId: null,
      academicYearId: year(),
      search: query,
      pageSize: 200,
    });
    expect(result.items.map((i) => i.id)).toContain(target.id);
  });

  it("stores the student's own phone in E.164, on register and on edit", async () => {
    as("studentAffairs");
    const section = sectionIn(jeddah(), (s) => s.gender !== "boys");
    const st = await svc.students.register(
      registration(section.id, [newGuardian("0501234567")], {
        student: {
          ...splitFullName("ليان محمد الحربي"),
          gender: "female",
          birthDate: "2020-03-14",
          phone: "٠٥٥ ٥٥٥ ٥٥٥٥",
          photoAttachmentId: null,
          notes: null,
        },
      }),
    );
    expect(st.phone).toBe("+966555555555");
    const updated = await svc.students.update(st.id, { phone: "0599999999" });
    expect(updated.phone).toBe("+966599999999");
    await expectCode(svc.students.update(st.id, { phone: "12" }), "validation");
    expect(
      (await svc.students.update(st.id, { phone: null })).phone,
    ).toBeNull();
  });

  it("a branch-limited user cannot edit another branch's student guardians", async () => {
    as("studentAffairs"); // Jeddah
    const id = studentWithTwo(); // Riyadh data (seed puts families by branch)
    const placement = db.enrollments.find((e) => e.studentId === id);
    if (placement?.branchId === jeddah()) return; // not applicable to this seed
    await expectCode(
      svc.students.setPayer(id, db.studentGuardians[0]?.guardianId ?? ""),
      "forbidden",
    );
  });
});

describe("register with fees in one step (DEC-028)", () => {
  const setup = async () => {
    as("financeAffairs");
    const section = sectionIn(riyadh(), (s) => s.gender !== "boys");
    const draft = await svc.finance.previewRegistrationFees({
      academicYearId: year(),
      sectionId: section.id,
      payerGuardianId: null,
      birthDate: "2020-03-14",
    });
    const items = draft.items
      .filter((i) => i.priceMinor !== null)
      .map((i) => ({ feeItemId: i.feeItemId, amountMinor: i.priceMinor ?? 0 }));
    if (items.length === 0) throw new Error("seed: no prices for the grade");
    return { section, draft, items };
  };

  it("previews the fees of a student not saved yet", async () => {
    const { draft } = await setup();
    expect(draft.studentId).toBeNull();
    expect(draft.enrollmentId).toBeNull();
    expect(draft.familySchedule).toBeNull();
    expect(draft.siblingOrder).toBe(1);
  });

  it("saves the student, the fees and the schedule lines together", async () => {
    const { section, draft, items } = await setup();
    const total = items.reduce((s, i) => s + i.amountMinor, 0);
    const half = Math.floor(total / 2);
    const res = await svc.students.registerWithFees({
      registration: registration(section.id, [newGuardian("050 765 4321")]),
      fees: {
        items,
        discounts: [],
        schedule: "keep",
        scheduleLines: [
          {
            dueDate: draft.scheduleStart,
            amountMinor: half,
            label: "الدفعة 1",
          },
          {
            dueDate: "2027-03-01",
            amountMinor: total - half,
            label: "الدفعة 2",
          },
        ],
      },
    });
    expect(res.familyAccountId).not.toBeNull();
    expect(
      db.charges.filter((c) => c.studentId === res.student.id),
    ).toHaveLength(items.length);
    const schedule = db.paymentSchedules.find(
      (p) => p.familyAccountId === res.familyAccountId,
    );
    expect(schedule?.lines.map((l) => l.amountMinor)).toEqual([
      half,
      total - half,
    ]);
  });

  it("saves nothing when the fees are rejected, and says it is the fees step", async () => {
    const { section, draft, items } = await setup();
    const students = db.students.length;
    const guardians = db.guardians.length;
    const err = await rejection(
      svc.students.registerWithFees({
        registration: registration(section.id, [newGuardian("050 765 4322")]),
        fees: {
          items,
          discounts: [],
          schedule: "keep",
          // More than the fees: rejected.
          scheduleLines: [
            {
              dueDate: draft.scheduleStart,
              amountMinor: 999_999_999,
              label: "الدفعة 1",
            },
          ],
        },
      }),
    );
    expect(err.details).toMatchObject({ step: "fees" });
    expect(err.message).toMatch(/مواعيد الدفع/);
    expect(db.students).toHaveLength(students);
    expect(db.guardians).toHaveLength(guardians);
  });
});

describe("guardian lookup for registration (DEC-028)", () => {
  it("finds a mother by phone and names the children's payer", async () => {
    as("financeAffairs");
    const link = db.studentGuardians.find(
      (l) => l.relation === "mother" && !l.isPayer,
    );
    const mother = db.guardians.find((g) => g.id === link?.guardianId);
    const payerLink = db.studentGuardians.find(
      (l) => l.studentId === link?.studentId && l.isPayer,
    );
    if (!mother || !payerLink) throw new Error("seed: no non-payer mother");
    const [hit] = await svc.students.lookupGuardians(mother.phone.slice(-7));
    expect(hit?.guardian.id).toBe(mother.id);
    expect(hit?.relation).toBe("mother");
    expect(hit?.isPayer).toBe(false);
    expect(hit?.payer?.id).toBe(payerLink.guardianId);
    expect(hit?.children.map((c) => c.id)).toContain(link?.studentId);
  });

  it("marks a payer as such, without another payer", async () => {
    as("financeAffairs");
    const link = db.studentGuardians.find((l) => l.isPayer);
    const g = db.guardians.find((x) => x.id === link?.guardianId);
    const res = await svc.students.lookupGuardians(g?.fullName ?? "-");
    const hit = res.find((r) => r.guardian.id === g?.id);
    expect(hit?.isPayer).toBe(true);
    expect(hit?.payer).toBeNull();
  });
});
