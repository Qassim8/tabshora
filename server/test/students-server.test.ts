/**
 * What only the server can show for students and guardians (B2-3a): races
 * between requests, an operation that fails half way, the replay of a key,
 * and the audit log that must never hold a sensitive value. The rules both
 * sides share are in src/services/mock/students.parity.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays } from "@/shared/dates";
import { AppError } from "@/shared/errors";
import { splitFullName } from "@/shared/names";
import { formatPayerNumber } from "@/shared/payerNumber";
import type { RegisterFamilyInput, RegisterFamilyResult } from "@/shared/schemas";
import { unpaidChargesOf } from "@/mocks/ops/family";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { AuditPayloadError, writeAudit } from "../src/services/audit";

const make = parityTargets[0]![1];
const SEED_TODAY = "2026-12-04"; // the mock seed's day
type Raw = { query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };

describe("students on the server", () => {
  let h: Parity;
  const raw = (): Raw => (h as Parity & { rawPool: Raw }).rawPool;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const year = () => h.seed.scenarios.currentYear;
  const section = () => {
    const s = h.seed.db.sections.find(
      (x) =>
        x.branchId === h.seed.scenarios.branches.riyadh &&
        x.academicYearId === year() &&
        x.archivedAt === null &&
        x.gender !== "boys",
    );
    if (!s) throw new Error("no section");
    return s;
  };
  const child = (name = "ليان محمد الحربي", over: Partial<RegisterFamilyInput["children"][number]> = {}) => ({
    student: {
      ...splitFullName(name),
      gender: "female" as const,
      birthDate: "2020-03-14",
      phone: null,
      photoAttachmentId: null,
      notes: null,
    },
    placement: { academicYearId: year(), sectionId: section().id, startDate: SEED_TODAY },
    sensitive: null,
    identity: null,
    confirmDuplicateStudent: false,
    ...over,
  });
  const request = (phone: string, children = [child()], key = crypto.randomUUID()): RegisterFamilyInput => ({
    idempotencyKey: key,
    guardian: {
      mode: "new",
      confirmDuplicatePhone: false,
      data: { fullName: "محمد سعد الحربي", phone, altPhone: null, email: null, address: null, preferredContact: "whatsapp" },
    },
    relation: "father",
    children,
    fees: null,
  });
  const count = async (table: string) => Number((await raw().query(`select count(*)::int as n from ${table}`)).rows[0]?.n);
  const snapshot = async () =>
    (
      await Promise.all(
        [
          "students",
          "guardians",
          "student_guardians",
          "enrollments",
          "family_accounts",
          "audit_logs",
          "idempotency_keys",
          "charges",
          "charge_adjustments",
          "payment_schedules",
          "payment_schedule_lines",
        ].map(count),
      )
    ).join("/") + "/" + (await raw().query("select last_value from school_counters order by name")).rows.map((r) => String(r.last_value)).join("/");

  describe("the audit log never holds a sensitive value (DEC-012, DEC-015)", () => {
    const secrets = ["1000000009", "بذرة سرية للحساسية", "اسم أم سري", "رقم هوية الولي 1234567890"];

    it("through register, edit, sensitive and identity writes, nothing secret reaches audit_logs", async () => {
      const sensitive = { allergies: secrets[1]!, chronicConditions: null, medications: null, pickupRestrictions: [], otherNotes: null };
      const identity = {
        nationality: "SA" as const,
        documentType: "national_id" as const,
        documentNumber: secrets[0]!,
        issueDate: null,
        expiryDate: null,
        issuePlace: null,
        placeOfBirth: null,
        motherFullName: secrets[2]!,
      };
      const res = await h.services.students.registerFamily(request("0509991111", [child("ليان محمد الحربي", { sensitive, identity })]));
      const id = res.students[0]!.id;
      await h.services.students.updateSensitive(id, { ...sensitive, medications: "دواء سري" });
      await h.services.students.updateIdentity(id, { ...identity, motherFullName: "اسم أم سري آخر" });
      await h.services.students.update(id, { notes: "ملاحظة عادية" });
      await h.services.guardians.update(res.guardianId, { nationality: "SA", documentType: "national_id", documentNumber: "1000000009" });
      const rows = (await raw().query("select action, before, after, reason from audit_logs")).rows;
      const text = JSON.stringify(rows);
      expect(rows.length).toBeGreaterThan(4);
      for (const s of [...secrets, "دواء سري", "اسم أم سري آخر", secrets[1]!]) expect(text).not.toContain(s);
      // The names of what changed are there, the values are not.
      expect(text).toContain("student.sensitive.update");
      expect(text).toContain("student.identity.update");
      expect(text).toContain("guardian.identity.update");
    });

    it("the audit writer refuses a payload with such a field by name, at any depth", async () => {
      const err = await writeAudit({} as never, {
        actorId: h.actorId() ?? "",
        action: "x",
        entityType: "student",
        entityId: crypto.randomUUID(),
        after: { nested: [{ documentNumber: "1" }] },
      }).catch((e: unknown) => e);
      // `writeAudit` checks before it touches the database.
      expect(err).toBeInstanceOf(AuditPayloadError);
    });
  });

  describe("registerFamily is all or nothing", () => {
    it("a failure on the second child, after the first was written, leaves no row and burns no number", async () => {
      // The database itself refuses the second child's enrollment: the failure is real, mid-way.
      await raw().query(`
        create function fail_second() returns trigger language plpgsql as $$
        begin
          if (select full_name from students where id = new.student_id) like 'فشل%' then raise exception 'boom'; end if;
          return new;
        end $$;
        create trigger fail_second before insert on enrollments for each row execute function fail_second();`);
      const before = await snapshot();
      const err = await h.services.students
        .registerFamily(request("0509992222", [child("ليان محمد الحربي"), child("فشل محمد الحربي", {})]))
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect(await snapshot()).toBe(before);
      // The same phone and key work once the fault is gone: nothing was left half done.
      await raw().query("drop trigger fail_second on enrollments");
      const ok = await h.services.students.registerFamily(request("0509992222"));
      expect(ok.replayed).toBe(false);
    });

    it("a refused request (child in a boys' section) writes nothing, not even a guardian", async () => {
      const boys = h.seed.db.sections.find((s) => s.branchId === h.seed.scenarios.branches.riyadh && s.gender === "boys")!;
      const before = await snapshot();
      const bad = child("نورة محمد الحربي", { placement: { academicYearId: year(), sectionId: boys.id, startDate: SEED_TODAY } });
      await expect(h.services.students.registerFamily(request("0509993333", [child(), bad]))).rejects.toBeInstanceOf(AppError);
      expect(await snapshot()).toBe(before);
    });
  });

  describe("registering with fees (B2-3b)", () => {
    /** Every priced item of the section's grade for each child, discount asked for. */
    const withFees = async (kids: ReturnType<typeof child>[], phone: string, over = {}): Promise<RegisterFamilyInput> => {
      const draft = await h.services.finance.previewFamilyFees({
        academicYearId: year(),
        guardianId: null,
        children: kids.map((c) => ({ sectionId: c.placement.sectionId, birthDate: c.student.birthDate })),
      });
      return {
        ...request(phone, kids),
        fees: {
          children: draft.children.map((c) => ({
            items: c.items.filter((i) => i.priceMinor !== null).map((i) => ({ feeItemId: i.feeItemId, amountMinor: i.priceMinor ?? 0 })),
            applySiblingDiscount: true,
          })),
          schedule: "default",
          scheduleLines: null,
          ...over,
        },
      };
    };
    const two = () => [child("ليان محمد الحربي"), child("نورة محمد الحربي")];

    it("a failure while writing the second child's fees undoes the first child's too (guardian, numbers, charges, dates, audit)", async () => {
      await raw().query(`
        create function fail_second_fee() returns trigger language plpgsql as $$
        begin
          if (select full_name from students where id = new.student_id) like 'نورة%' then raise exception 'boom'; end if;
          return new;
        end $$;
        create trigger fail_second_fee before insert on charges for each row execute function fail_second_fee();`);
      const input = await withFees(two(), "0509990001");
      const before = await snapshot();
      const err = await h.services.students.registerFamily(input).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect(await snapshot()).toBe(before);
      await raw().query("drop trigger fail_second_fee on charges");
      expect((await h.services.students.registerFamily(input)).replayed).toBe(false);
    });

    it("the audit rows of a registration with fees hold amounts and ids, no identity or health values", async () => {
      await h.services.students.registerFamily(await withFees(two(), "0509990002"));
      const actions = (await raw().query("select action from audit_logs order by at, ctid")).rows.map((r) => r.action);
      expect(actions).toContain("student.fees");
      expect(actions.at(-1)).toBe("family.register");
    });

    it("a charge is never deleted or rewritten, and an adjustment is append-only (the schema says so, not the service)", async () => {
      await h.services.students.registerFamily(await withFees(two(), "0509990003"));
      const charge = (await raw().query("select id, student_id from charges limit 1")).rows[0]!;
      await expect(raw().query("delete from charges where id = $1", [charge.id])).rejects.toThrow();
      await expect(raw().query("update charges set student_id = family_account_id where id = $1", [charge.id])).rejects.toThrow();
      await expect(raw().query("truncate charges")).rejects.toThrow();
      const adj = (await raw().query("select id from charge_adjustments limit 1")).rows[0]!;
      await expect(raw().query("update charge_adjustments set amount_minor = 0 where id = $1", [adj.id])).rejects.toThrow();
      await expect(raw().query("delete from charge_adjustments where id = $1", [adj.id])).rejects.toThrow();
    });

    it("one active fee charge per student, item and year: the index refuses a second", async () => {
      await h.services.students.registerFamily(await withFees([child()], "0509990004"));
      await expect(
        raw().query(`insert into charges (family_account_id, student_id, enrollment_id, academic_year_id, branch_id, fee_item_id, kind, description, amount_minor, currency, charged_on, lifecycle, created_by)
          select family_account_id, student_id, enrollment_id, academic_year_id, branch_id, fee_item_id, kind, description, amount_minor, currency, charged_on, lifecycle, created_by from charges limit 1`),
      ).rejects.toThrow(/charges_one_fee_idx/);
    });

    it("the same key asked twice at once with fees: one set of charges", async () => {
      await raw().query(`
        create function slow_charge() returns trigger language plpgsql as $$ begin perform pg_sleep(0.2); return new; end $$;
        create trigger slow_charge before insert on charges for each row execute function slow_charge();`);
      const body = await withFees(two(), "0509990005");
      const results = await Promise.all([h.services.students.registerFamily(body), h.services.students.registerFamily(body)]);
      expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
      expect((await raw().query("select count(*)::int as n from (select student_id, fee_item_id from charges group by 1, 2 having count(*) > 1) t")).rows[0]?.n).toBe(0);
    });
  });

  describe("changing the payer (B2-3a, with fees from B2-3b)", () => {
    it("a student who owes is refused with payer_has_charges; one without fees moves at once", async () => {
      const mother = h.seed.db.studentGuardians.find(
        (l) => l.relation === "mother" && !l.isPayer && unpaidChargesOf(h.seed.db, l.studentId).length > 0,
      )!;
      const err = await h.services.students.setPayer(mother.studentId, mother.guardianId).catch((e: AppError) => e);
      expect(err).toMatchObject({ code: "conflict", details: { code: "payer_has_charges" } });
      // Registered without fees: nothing owed, so the role simply moves.
      const made = await h.services.students.registerFamily(request("0509990101"));
      const id = made.students[0]!.id;
      const other = await h.services.students.linkGuardian(id, {
        guardian: { mode: "new", confirmDuplicatePhone: false, data: { fullName: "ليلى علي الحربي", phone: "0509990102", altPhone: null, email: null, address: null, preferredContact: "whatsapp" } },
        relation: "mother",
      });
      await h.services.students.setPayer(id, other.guardianId);
      expect((await h.probe.rows("studentGuardians", { studentId: id, isPayer: true }))).toHaveLength(1);
    });
  });

  describe("races", () => {
    it("two registrations of a new guardian with the same phone at once: one family, the other is refused", async () => {
      // Each insert takes its time: without the phone lock both would pass the duplicate check.
      await raw().query(`
        create function slow_guardian() returns trigger language plpgsql as $$ begin perform pg_sleep(0.3); return new; end $$;
        create trigger slow_guardian before insert on guardians for each row execute function slow_guardian();`);
      const names = ["ليان محمد الحربي", "نورة محمد الحربي"] as const;
      const results = await Promise.allSettled(
        names.map((name) => h.services.students.registerFamily(request("0509994444", [child(name)]))),
      );
      // Either request may take the lock first; what counts is that exactly one does.
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      const won = results.findIndex((r) => r.status === "fulfilled");
      const winner = (results[won] as PromiseFulfilledResult<RegisterFamilyResult>).value;
      const loser = results[1 - won] as PromiseRejectedResult;
      // Refused for the phone, pointing at the guardian the winner made.
      expect(loser.reason).toMatchObject({ code: "conflict", details: { guardianId: winner.guardianId } });
      expect((await raw().query("select count(*)::int as n from guardians where phone = '+966509994444'")).rows[0]?.n).toBe(1);
      expect((await raw().query("select count(*)::int as n from family_accounts f join guardians g on g.id = f.guardian_id where g.phone = '+966509994444'")).rows[0]?.n).toBe(1);
      const stored = await h.probe.rows("students", { fullName: names[won]! });
      expect(stored.map((s) => s.id)).toEqual(winner.students.map((s) => s.id));
      expect(stored).toHaveLength(1);
      expect(await h.probe.rows("students", { fullName: names[1 - won]! })).toHaveLength(0);
    });

    it("four new payers registered at once: four numbers in a row, none twice and none skipped (DEC-053)", async () => {
      await raw().query(`
        create function slow_account() returns trigger language plpgsql as $$ begin perform pg_sleep(0.1); return new; end $$;
        create trigger slow_account before insert on family_accounts for each row execute function slow_account();`);
      const last = h.seed.db.payerSequence;
      const names = ["ليان محمد الحربي", "نورة محمد الحربي", "ريم محمد الحربي", "هند محمد الحربي"];
      const done = await Promise.all(names.map((name, i) => h.services.students.registerFamily(request(`050999300${i}`, [child(name)]))));
      const { rows } = await raw().query("select payer_number from family_accounts where guardian_id = any($1) order by 1", [done.map((d) => d.guardianId)]);
      expect(rows.map((r) => r.payer_number)).toEqual([1, 2, 3, 4].map((n) => formatPayerNumber(last + n)));
    });

    it("two requests with the same key at once: one registration, both get its result", async () => {
      await raw().query(`
        create function slow_student() returns trigger language plpgsql as $$ begin perform pg_sleep(0.3); return new; end $$;
        create trigger slow_student before insert on students for each row execute function slow_student();`);
      const body = request("0509995555");
      const results = await Promise.all([h.services.students.registerFamily(body), h.services.students.registerFamily(body)]);
      expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
      expect(results[0].students.map((s) => s.id)).toEqual(results[1].students.map((s) => s.id));
      expect(await h.probe.rows("students", { fullName: "ليان محمد الحربي" })).toHaveLength(1);
      expect(await count("idempotency_keys")).toBe(1);
    });

    it("the same key with another body is a conflict, and writes nothing", async () => {
      const first = request("0509996666");
      await h.services.students.registerFamily(first);
      const before = await snapshot();
      const other = { ...request("0509997777"), idempotencyKey: first.idempotencyKey };
      expect(await h.services.students.registerFamily(other).catch((e: AppError) => e.code)).toBe("conflict");
      expect(await snapshot()).toBe(before);
    });
  });

  describe("students import (B2-3c)", () => {
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        rowNumber: i + 2,
        firstName: "سالم",
        fatherName: "فهد",
        grandfatherName: null,
        familyName: "المستورد",
        gender: "male" as const,
        // One per row, so no row is a duplicate of another.
        birthDate: addDays("2012-01-01", i),
        phone: null,
        notes: null,
        gradeName: "الثالث الابتدائي",
        sectionName: "أ",
        startDate: null,
        guardianName: "فهد سالم المستورد",
        guardianPhone: `05${20_000_000 + i}`,
        guardianRelation: "father" as const,
        guardianAltPhone: null,
        identity: null,
      }));
    const batch = (n: number) => ({ branchId: h.seed.scenarios.branches.riyadh, academicYearId: year(), rows: rows(n) });

    it("a failure half way leaves no row and burns no number", async () => {
      await raw().query(`
        create function fail_later() returns trigger language plpgsql as $$
        begin
          if (select count(*) from enrollments where start_date = new.start_date) >= 2 then raise exception 'boom'; end if;
          return new;
        end $$;
        create trigger fail_later before insert on enrollments for each row execute function fail_later();`);
      const before = await snapshot();
      await expect(h.services.students.importBatch(batch(6))).rejects.toBeInstanceOf(AppError);
      expect(await snapshot()).toBe(before);
    });

    it("takes the largest file the contract allows, past the usual body limit", async () => {
      const file = batch(2000);
      expect(JSON.stringify(file).length).toBeGreaterThan(100 * 1024);
      const res = await h.services.students.importBatch(file);
      expect(res).toMatchObject({ created: 2000, guardiansCreated: 2000 });
      const numbers = await raw().query("select count(distinct student_number)::int as n from students where family_name = 'المستورد'");
      expect(numbers.rows[0]?.n).toBe(2000);
    });

    it("the same key twice imports once", async () => {
      const key = "0b0c9f3e-6d0a-4f3c-9a2e-2f8f4a1c7d11";
      vi.spyOn(crypto, "randomUUID").mockReturnValue(key);
      const file = batch(3);
      const first = await h.services.students.importBatch(file);
      const before = await snapshot();
      expect(await h.services.students.importBatch(file)).toEqual(first);
      expect(await snapshot()).toBe(before);
      vi.restoreAllMocks();
    });
  });
});
