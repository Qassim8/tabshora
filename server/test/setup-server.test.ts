/**
 * What only the server can show for the school setup (B2-2): races between
 * requests, the database's own constraints behind the service rules, and the
 * HTTP edges (no session, CSRF). The rules both sides share are in
 * src/services/mock/setup.parity.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";

const make = parityTargets[0]![1];
const codeOf = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};

describe("school setup on the server", () => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const year = (name: string, startDate: string, endDate: string) => ({ name, startDate, endDate, terms: [] });

  it("two requests setting a different current year at once leave exactly one current year", async () => {
    const a = await h.services.academic.createYear(year("2027–2028", "2027-08-30", "2028-06-10"));
    const b = await h.services.academic.createYear(year("2028–2029", "2028-08-30", "2029-06-10"));
    const results = await Promise.allSettled([
      h.services.academic.setCurrentYear(a.id),
      h.services.academic.setCurrentYear(b.id),
    ]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    const current = await h.probe.rows<{ id: string }>("academicYears", { isCurrent: true });
    expect(current).toHaveLength(1);
  });

  it("two requests creating overlapping years at once: one wins, the other is refused", async () => {
    // Each insert takes its time, so without the setup lock both would pass the overlap check.
    await slowInserts(h, "academic_years");
    const results = await Promise.allSettled([
      h.services.academic.createYear(year("2027–2028", "2027-08-30", "2028-06-10")),
      h.services.academic.createYear(year("2027–2028 ب", "2027-09-15", "2028-05-30")),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({ code: "validation" });
    expect(await h.probe.rows("academicYears", { name: "2027–2028" })).toHaveLength(1);
  });

  it("two 'add N sections' at once never reuse a name", async () => {
    await slowInserts(h, "sections");
    const grade = h.seed.db.grades[0]!.id;
    const branch = h.seed.scenarios.branches.jeddah;
    const input = {
      branchId: branch,
      academicYearId: h.seed.scenarios.currentYear,
      gradeId: grade,
      count: 2,
      gender: "mixed" as const,
      capacity: null,
    };
    const before = (await h.probe.rows<{ name: string }>("sections", { branchId: branch, gradeId: grade })).length;
    const results = await Promise.all([h.services.academic.addSections(input), h.services.academic.addSections(input)]);
    const names = results.flat().map((s) => s.name);
    expect(new Set(names).size).toBe(4);
    const rows = await h.probe.rows<{ name: string; archivedAt: string | null }>("sections", {
      branchId: branch,
      gradeId: grade,
    });
    expect(rows.length).toBe(before + 4);
  });

  it("two requests creating the same branch code at once: one wins", async () => {
    const input = {
      name: "فرع",
      code: "RACE",
      address: null,
      phone: null,
      managerEmployeeId: null,
      genderPolicy: "mixed" as const,
      timezone: null,
      defaultCountryCode: null,
      operatingCurrency: null,
    };
    const results = await Promise.allSettled([
      h.services.school.createBranch(input),
      h.services.school.createBranch(input),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await h.probe.rows("branches", { code: "RACE" })).toHaveLength(1);
    // Its cashbox and currency row were created in the same transaction, once.
    const [b] = await h.probe.rows<{ id: string }>("branches", { code: "RACE" });
    expect(await h.probe.rows("cashboxes", { branchId: b?.id })).toHaveLength(1);
  });

  it("a failure half way leaves nothing behind (branch, currency row, cashbox, audit)", async () => {
    const branches = (await h.probe.rows("branches")).length;
    const currencyRows = (await h.probe.rows("branchCurrencySettings")).length;
    const audits = (await h.probe.rows("auditLogs")).length;
    // The cashbox insert fails after the branch and its currency row were written.
    await rawUpdate(
      h,
      `create function fail_cashbox() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
       create trigger fail_cashbox before insert on cashboxes for each row execute function fail_cashbox();`,
    );
    await expect(
      h.services.school.createBranch({
          name: "فرع",
          code: "HALF",
          address: null,
          phone: null,
          managerEmployeeId: null,
          genderPolicy: "mixed",
          timezone: null,
          defaultCountryCode: null,
          operatingCurrency: null,
        }),
    ).rejects.toBeInstanceOf(AppError);
    expect((await h.probe.rows("branches")).length).toBe(branches);
    expect((await h.probe.rows("branchCurrencySettings")).length).toBe(currencyRows);
    expect((await h.probe.rows("auditLogs")).length).toBe(audits);
  });

  it("the audit entry of a school change holds the changed fields only, with the actor and the request", async () => {
    const s = await h.services.school.getSettings();
    await h.services.school.updateSettings({
      name: s.name,
      logoAttachmentId: null,
      phone: s.phone,
      email: s.email,
      address: "عنوان جديد",
      taxNumber: s.taxNumber,
      commercialRegister: s.commercialRegister,
      receiptFooter: s.receiptFooter,
      receiptPaperSize: s.receiptPaperSize,
      timezone: s.timezone,
      defaultCountryCode: s.defaultCountryCode,
      referenceCurrency: s.referenceCurrency,
    });
    const row = (await h.probe.rows<Record<string, unknown>>("auditLogs", { action: "school.update" })).at(-1);
    expect(row?.actorId).toBe(h.actorId());
    expect(row?.after).toEqual({ address: "عنوان جديد" });
    expect(String(row?.requestId)).toMatch(/^[0-9a-f-]{36}$/);
  });

  describe("the database says no too, behind the service rules", () => {
    it("one current year: a second one cannot be written", async () => {
      const y = await h.services.academic.createYear(year("2027–2028", "2027-08-30", "2028-06-10"));
      // Through SQL as the application role would, bypassing the service.
      const err = await rawUpdate(h, `update academic_years set is_current = true where id = '${y.id}'`);
      expect(err).toContain("academic_years_one_current_idx");
    });

    it("a live section name is unique per branch, year and grade", async () => {
      const s = h.seed.db.sections[0]!;
      const err = await rawInsertSection(h, s.branchId, s.academicYearId, s.gradeId, s.name);
      expect(err).toContain("sections_name_live_idx");
    });

    it("the same insert with another name goes through (the refusal above is the name, nothing else)", async () => {
      const s = h.seed.db.sections[0]!;
      const err = await rawInsertSection(h, s.branchId, s.academicYearId, s.gradeId, `${s.name}-x`);
      expect(err).toBe("");
    });
  });

  describe("HTTP edges", () => {
    it("no session: every setup read answers unauthenticated", async () => {
      const anon = await make();
      expect(await codeOf(anon.services.school.getSettings())).toBe("unauthenticated");
      expect(await codeOf(anon.services.academic.listYears())).toBe("unauthenticated");
      expect(await codeOf(anon.services.academic.structure())).toBe("unauthenticated");
      await anon.close();
    });

    it("an id that is not a uuid is a validation error, not a server error", async () => {
      expect(await codeOf(h.services.academic.setCurrentYear("not-a-uuid"))).toBe("validation");
    });
  });
});

/** Every insert into `table` takes 300 ms, to open the window a missing lock would leave. */
async function slowInserts(h: Parity, table: string): Promise<void> {
  await rawUpdate(
    h,
    `create function slow_${table}() returns trigger language plpgsql as $$ begin perform pg_sleep(0.3); return new; end $$;
     create trigger slow_${table} before insert on ${table} for each row execute function slow_${table}();`,
  );
}

/* ---- raw SQL as the owner (the probe's pool), to show what the schema refuses ---- */

async function rawUpdate(h: Parity, text: string): Promise<string> {
  const pool = (h as Parity & { rawPool?: { query(t: string): Promise<unknown> } }).rawPool;
  if (!pool) throw new Error("the http parity harness exposes rawPool");
  try {
    await pool.query(text);
    return "";
  } catch (e) {
    return String((e as { constraint?: string; message?: string }).constraint ?? (e as Error).message);
  }
}

async function rawInsertSection(
  h: Parity,
  branchId: string,
  yearId: string,
  gradeId: string,
  name: string,
): Promise<string> {
  const user = h.seed.users.owner;
  return rawUpdate(
    h,
    `insert into sections (branch_id, academic_year_id, grade_id, name, gender, created_by)
     values ('${branchId}', '${yearId}', '${gradeId}', '${name}', 'mixed', '${user}')`,
  );
}
