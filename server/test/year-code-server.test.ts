/**
 * What only the server can show for DEC-045: a year's dates changing while a
 * receipt of that year is being approved. The rule itself is in
 * src/services/mock/setup.parity.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import type { CreatePaymentInput } from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";

const make = parityTargets[0]![1];

describe("a year's code while a receipt is approved (server)", () => {
  let h: Parity;
  const raw = () => (h as Parity & { rawPool: pg.Pool }).rawPool;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  /** Until one request waits on a lock in this database. */
  const blocked = async () => {
    for (let i = 0; i < 200; i++) {
      const r = await raw().query(
        "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
      if (Number(r.rows[0]?.n) >= 1) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error("the request never waited on a lock");
  };
  const fresh = () => h.services.academic.createYear({ name: "عام جديد", startDate: "2027-08-30", endDate: "2028-06-10", terms: [] });
  const cashbox = () => {
    const family = h.seed.scenarios.families.threeKids;
    const charge = h.seed.db.charges.find((c) => c.familyAccountId === family && c.lifecycle === "active")!;
    return { family, box: h.seed.db.cashboxes.find((b) => b.branchId === charge.branchId && b.currency === charge.currency)! };
  };

  const saveDraft = () => {
    const { family, box } = cashbox();
    const input: CreatePaymentInput = {
      idempotencyKey: crypto.randomUUID(), familyAccountId: family, cashboxId: box.id, currency: box.currency,
      receivedOn: SEED_TODAY, notes: null, approve: false,
      lines: [{ method: "cash", currency: box.currency, amountMinor: 1000, reference: null }],
      totalMinor: 1000,
    };
    return h.services.finance.createPayment(input);
  };

  it("a draft approved while its branch takes a new code is numbered with the new one", async () => {
    const draft = await saveDraft();
    const holder = await raw().connect();
    try {
      await holder.query("begin");
      await holder.query("select id from branches where id = $1 for update", [draft.branchId]);
      await holder.query("update branches set code = 'NEWC' where id = $1", [draft.branchId]);
      const approving = h.services.finance.approvePayment(draft.id, crypto.randomUUID());
      await blocked();
      await holder.query("commit");
      expect((await approving).number).toMatch(/^RCPT-NEWC-/);
    } finally {
      holder.release();
    }
  });

  it("a draft approved while the year's dates change is numbered with the new code", async () => {
    const year = await fresh();
    // The year of today's receipts, with none yet: of two years, the one that started last.
    await raw().query("update academic_years set start_date = '2026-12-01', end_date = '2027-06-10' where id = $1", [year.id]);
    const draft = await saveDraft();

    const holder = await raw().connect();
    try {
      await holder.query("begin");
      await holder.query("select id from academic_years where id = $1 for update", [year.id]);
      await holder.query("update academic_years set start_date = '2028-08-30', end_date = '2029-06-10' where id = $1", [year.id]);
      const approving = h.services.finance.approvePayment(draft.id, crypto.randomUUID());
      await blocked();
      await holder.query("commit");
      expect((await approving).number).toMatch(/-2829-000001$/);
    } finally {
      holder.release();
    }
  });

  it("dates that change while a first receipt is being numbered wait for it, then are refused", async () => {
    const year = await fresh();
    const holder = await raw().connect();
    try {
      await holder.query("begin");
      // What an approval writes: the counter's row, whose foreign key holds the year.
      await holder.query("insert into receipt_counters (branch_id, academic_year_id, last_value) values ($1, $2, 1)", [cashbox().box.branchId, year.id]);
      const changing = h.services.academic.updateYear(year.id, { name: "عام جديد", startDate: "2028-08-30", endDate: "2029-06-10", terms: [] });
      const refused = expect(changing).rejects.toMatchObject({ code: "conflict" });
      await blocked();
      await holder.query("commit");
      await refused;
    } finally {
      holder.release();
    }
    expect(await h.probe.rows("academicYears", { id: year.id })).toMatchObject([{ startDate: "2027-08-30" }]);
  });
});
