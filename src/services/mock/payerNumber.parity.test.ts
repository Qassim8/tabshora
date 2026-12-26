/**
 * The number of a paying guardian and what a registration can carry since
 * DEC-053: a second phone and the preferred contact, another guardian, and
 * each child's health notes. Runs on the mock and on the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Id, RegisterFamilyInput } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { splitFullName } from "@/shared/names";
import { formatPayerNumber } from "@/shared/payerNumber";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

type Guardian = RegisterFamilyInput["guardian"];
const code = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  if (!(e instanceof AppError)) throw new Error("expected an AppError");
  return e;
};

describe.each(parityTargets)("payer number and full registration (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const year = () => h.seed.scenarios.currentYear;
  const branch = () => h.seed.scenarios.branches.riyadh;

  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const child = (
    name: string,
    birthDate: string,
    sensitive: RegisterFamilyInput["children"][number]["sensitive"] = null,
  ) => {
    const section = h.seed.db.sections.find(
      (x) =>
        x.branchId === branch() &&
        x.academicYearId === year() &&
        x.archivedAt === null &&
        x.gender !== "boys",
    );
    if (!section) throw new Error("no section");
    return {
      student: {
        ...splitFullName(name),
        gender: "female" as const,
        birthDate,
        phone: null,
        photoAttachmentId: null,
        notes: null,
      },
      placement: {
        academicYearId: year(),
        sectionId: section.id,
        startDate: SEED_TODAY,
      },
      sensitive,
    };
  };
  const person = (
    fullName: string,
    phone: string,
    over: Partial<Extract<Guardian, { mode: "new" }>["data"]> = {},
  ): Guardian => ({
    mode: "new",
    confirmDuplicatePhone: false,
    data: {
      fullName,
      phone,
      altPhone: null,
      email: null,
      address: null,
      preferredContact: "whatsapp",
      ...over,
    },
  });
  const family = (over: Partial<RegisterFamilyInput> = {}): RegisterFamilyInput => ({
    idempotencyKey: crypto.randomUUID(),
    guardian: person("سالم عبدالله الزهراني", "0507771111"),
    relation: "father",
    children: [child("ريم سالم عبدالله الزهراني", "2018-01-10")],
    fees: null,
    ...over,
  });
  const numberOf = async (guardianId: Id) =>
    (await h.probe.rows<{ payerNumber: string }>("familyAccounts", { guardianId }))[0]
      ?.payerNumber;
  const families = (search: string) =>
    svc().finance.listFamilies({
      academicYearId: year(),
      branchId: null,
      search,
      page: 1,
      pageSize: 50,
    });

  describe("the number", () => {
    it("is the next one for each new payer, and one for all the payer's children", async () => {
      const last = h.seed.db.payerSequence;
      const a = await svc().students.registerFamily(family());
      const b = await svc().students.registerFamily(
        family({
          guardian: person("سالم عبدالله الزهراني", "0507772222"),
          children: [child("مها سالم عبدالله الزهراني", "2016-01-10")],
        }),
      );
      expect(await numberOf(a.guardianId)).toBe(formatPayerNumber(last + 1));
      expect(await numberOf(b.guardianId)).toBe(formatPayerNumber(last + 2));
      await svc().students.registerFamily(
        family({
          guardian: { mode: "existing", guardianId: a.guardianId },
          children: [child("هيا سالم عبدالله الزهراني", "2014-01-10")],
        }),
      );
      expect(await numberOf(a.guardianId)).toBe(formatPayerNumber(last + 1));
    });

    it("a refused registration uses no number", async () => {
      const last = h.seed.db.payerSequence;
      await code(
        svc().students.registerFamily(
          family({
            otherGuardian: {
              guardian: person("نورة علي", "0507771111"),
              relation: "mother",
            },
          }),
        ),
      );
      const ok = await svc().students.registerFamily(family());
      expect(await numberOf(ok.guardianId)).toBe(formatPayerNumber(last + 1));
    });

    it("a guardian who becomes the payer gets one", async () => {
      const last = h.seed.db.payerSequence;
      const res = await svc().students.registerFamily(
        family({
          otherGuardian: {
            guardian: person("نورة علي القحطاني", "0507773333"),
            relation: "mother",
          },
        }),
      );
      const studentId = res.students[0]?.id ?? "";
      const mother = (
        await h.probe.rows<{ guardianId: Id; isPayer: boolean }>("studentGuardians", { studentId })
      ).find((l) => !l.isPayer);
      expect(await numberOf(mother?.guardianId ?? "")).toBeUndefined();
      await svc().students.setPayer(studentId, mother?.guardianId ?? "");
      expect(await numberOf(mother?.guardianId ?? "")).toBe(formatPayerNumber(last + 2));
    });

    it("tells apart two payers of the same name, wherever one searches", async () => {
      const a = await svc().students.registerFamily(family());
      const b = await svc().students.registerFamily(
        family({
          guardian: person("سالم عبدالله الزهراني", "0507772222"),
          children: [child("مها سالم عبدالله الزهراني", "2016-01-10")],
        }),
      );
      const number = (await numberOf(b.guardianId)) ?? "";
      const digits = String(Number(number.slice(2)));

      // By name: both. By number, written in any way: that one.
      const byName = (await families("سالم عبدالله الزهراني")).items.map((f) => f.guardianId);
      expect(byName).toEqual(expect.arrayContaining([a.guardianId, b.guardianId]));
      for (const typed of [number, number.toLowerCase(), `P${digits}`]) {
        const found = await families(typed);
        expect(found.items.map((f) => f.guardianId)).toEqual([b.guardianId]);
        expect(found.items[0]?.payerNumber).toBe(number);
      }
      // Bare digits may be in a phone too; the payer of that number comes first.
      expect((await families(digits)).items[0]?.guardianId).toBe(b.guardianId);
      const desc = await svc().finance.listFamilies({
        academicYearId: year(),
        branchId: null,
        search: digits,
        sortBy: "guardianName",
        sortDir: "desc",
        page: 1,
        pageSize: 50,
      });
      expect(desc.items[0]?.guardianId).toBe(b.guardianId);

      expect((await svc().guardians.list({ search: number, page: 1, pageSize: 20 })).items.map((g) => g.id)).toEqual([b.guardianId]);
      expect((await svc().students.searchGuardians(number)).map((g) => g.id)).toEqual([b.guardianId]);
      const hits = await svc().students.lookupGuardians(digits);
      expect(hits[0]).toMatchObject({ payerNumber: number, guardian: { id: b.guardianId } });
      const students = await svc().students.list({
        academicYearId: year(),
        branchId: null,
        search: number,
        page: 1,
        pageSize: 20,
      });
      expect(students.items.map((s) => s.id)).toEqual([b.students[0]?.id]);
    });

    it("finds a payer's receipts, and is printed on a new receipt", async () => {
      const paid = h.seed.db.payments.find((p) => p.status === "approved");
      const account = h.seed.db.familyAccounts.find((f) => f.id === paid?.familyAccountId);
      if (!paid || !account) throw new Error("no receipt");
      const list = await svc().finance.listPayments({
        branchId: null,
        search: account.payerNumber,
        page: 1,
        pageSize: 100,
      });
      expect(list.items.map((p) => p.id)).toContain(paid.id);
      expect(new Set(list.items.map((p) => p.familyAccountId))).toEqual(new Set([account.id]));
      expect(list.items[0]?.payerNumber).toBe(account.payerNumber);

      // Bare digits are in receipt numbers too: this payer's receipts come first, either way round.
      for (const sortDir of ["asc", "desc"] as const) {
        const bare = await svc().finance.listPayments({
          branchId: null,
          search: String(Number(account.payerNumber.slice(2))),
          sortBy: "receivedOn",
          sortDir,
          page: 1,
          pageSize: 100,
        });
        const theirs = bare.items.map((p) => p.familyAccountId === account.id);
        expect(theirs.slice(0, list.total).every(Boolean)).toBe(true);
        expect(theirs.slice(list.total).some(Boolean)).toBe(false);
      }

      const receipt = await svc().finance.getReceipt(paid.id);
      expect(receipt.payerNumber).toBe(account.payerNumber);
      expect(receipt.payment.receipt?.payer.payerNumber).toBe(account.payerNumber);
    });
  });

  describe("the registration", () => {
    it("keeps the second phone, the preferred contact and the e-mail", async () => {
      const res = await svc().students.registerFamily(
        family({
          guardian: person("سالم عبدالله الزهراني", "0507771111", {
            altPhone: "0507779999",
            preferredContact: "email",
            email: "salem@example.com",
          }),
        }),
      );
      const { guardian } = await svc().guardians.get(res.guardianId);
      expect(guardian).toMatchObject({
        phone: "+966507771111",
        altPhone: "+966507779999",
        preferredContact: "email",
        email: "salem@example.com",
      });
    });

    it("links another guardian to every child: never the payer nor the first contact", async () => {
      const res = await svc().students.registerFamily(
        family({
          children: [
            child("ريم سالم عبدالله الزهراني", "2018-01-10"),
            child("مها سالم عبدالله الزهراني", "2016-01-10"),
          ],
          otherGuardian: {
            guardian: person("نورة علي القحطاني", "0507773333"),
            relation: "mother",
          },
        }),
      );
      const mothers = new Set<Id>();
      for (const s of res.students) {
        const links = await h.probe.rows<{
          guardianId: Id;
          relation: string;
          isPayer: boolean;
          isPrimaryContact: boolean;
        }>("studentGuardians", { studentId: s.id });
        expect(links).toHaveLength(2);
        expect(links.find((l) => l.guardianId === res.guardianId)).toMatchObject({
          relation: "father",
          isPayer: true,
          isPrimaryContact: true,
        });
        const other = links.find((l) => l.guardianId !== res.guardianId);
        expect(other).toMatchObject({
          relation: "mother",
          isPayer: false,
          isPrimaryContact: false,
        });
        mothers.add(other?.guardianId ?? "");
      }
      // One record for the mother, not one per child.
      expect(mothers.size).toBe(1);
    });

    it("takes a registered guardian as the other one", async () => {
      const known = h.seed.db.guardians[0];
      if (!known) throw new Error("no guardian");
      const before = (await h.probe.rows("guardians")).length;
      const res = await svc().students.registerFamily(
        family({
          otherGuardian: {
            guardian: { mode: "existing", guardianId: known.id },
            relation: "uncle",
          },
        }),
      );
      expect((await h.probe.rows("guardians")).length).toBe(before + 1);
      const links = await h.probe.rows<{ guardianId: Id }>("studentGuardians", {
        studentId: res.students[0]?.id ?? "",
      });
      expect(links.map((l) => l.guardianId)).toContain(known.id);
    });

    it("refuses the same person twice, by record or by phone, and writes nothing", async () => {
      const known = h.seed.db.guardians[0];
      if (!known) throw new Error("no guardian");
      const before = (await h.probe.rows("students")).length;
      const same: Guardian = { mode: "existing", guardianId: known.id };
      const twice = await code(
        svc().students.registerFamily(
          family({ guardian: same, otherGuardian: { guardian: same, relation: "mother" } }),
        ),
      );
      expect(twice.code).toBe("validation");
      expect(twice.message).toBe("لا يُضاف ولي الأمر نفسه مرتين");
      const phone = await code(
        svc().students.registerFamily(
          family({
            otherGuardian: { guardian: person("نورة علي", "+966507771111"), relation: "mother" },
          }),
        ),
      );
      expect(phone.code).toBe("conflict");
      const taken = await code(
        svc().students.registerFamily(
          family({
            otherGuardian: { guardian: person("نورة علي", known.phone), relation: "mother" },
          }),
        ),
      );
      expect(taken).toMatchObject({ code: "conflict", details: { guardianId: known.id } });
      expect((await h.probe.rows("students")).length).toBe(before);
    });

    it("saves each child's own health and pickup notes, and never logs them", async () => {
      const notes = {
        allergies: "الفول السوداني",
        chronicConditions: null,
        medications: "بخاخ الربو",
        pickupRestrictions: [{ personName: "خالد سعد", reason: "قرار محكمة" }],
        otherNotes: null,
      };
      const res = await svc().students.registerFamily(
        family({
          children: [
            child("ريم سالم عبدالله الزهراني", "2018-01-10", notes),
            child("مها سالم عبدالله الزهراني", "2016-01-10"),
          ],
        }),
      );
      const [first, second] = res.students;
      expect(await svc().students.getSensitive(first?.id ?? "")).toMatchObject(notes);
      expect(await svc().students.getSensitive(second?.id ?? "")).toBeNull();
      const log = JSON.stringify(await h.probe.rows("auditLogs"));
      for (const secret of ["الفول السوداني", "بخاخ الربو", "قرار محكمة"])
        expect(log).not.toContain(secret);
    });
  });
});
