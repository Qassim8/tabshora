/**
 * What only the server can show for undoing money (B3-1): two requests at
 * once on one receipt, one payer or one discount, a failure in the middle, a
 * day closed while the request waits, and what the database itself refuses.
 * The rules both sides share are in src/services/mock/payments.parity.test.ts
 * and discounts.parity.test.ts.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import type { CreatePaymentInput, Id, Payment, PaymentMethod } from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";

const make = parityTargets[0]![1];
type ServerParity = Parity & { rawPool: pg.Pool };

describe("undoing money on the server", () => {
  let h: ServerParity;
  const raw = () => h.rawPool;
  const finance = () => h.services.finance;
  const key = () => crypto.randomUUID();

  beforeEach(async () => {
    h = (await make()) as ServerParity;
    await h.arrange.financePolicy({ refundPolicy: "manual" });
    await h.as("owner");
  });
  afterEach(() => h.close());

  const year = () => h.seed.scenarios.currentYear;
  const family = () => h.seed.scenarios.families.threeKids;
  const charge = () =>
    h.seed.db.charges.find((c) => c.familyAccountId === family() && c.academicYearId === year() && c.lifecycle === "active")!;
  const summary = async () => (await finance().getFamily(family(), year())).summaries[0]!;
  const left = async () => (await summary()).remainingMinor;
  const box = () => h.seed.db.cashboxes.find((b) => b.branchId === charge().branchId && b.currency === charge().currency)!;
  const input = (amountMinor: number, method: PaymentMethod = "cash"): CreatePaymentInput => ({
    idempotencyKey: key(), familyAccountId: family(), cashboxId: box().id, currency: charge().currency, receivedOn: SEED_TODAY, notes: null,
    lines: [{ method, currency: charge().currency, amountMinor, reference: method === "cash" ? null : "T1" }], totalMinor: amountMinor, approve: true,
  });
  const pay = (amountMinor: number, method?: PaymentMethod) => finance().createPayment(input(amountMinor, method));
  const cancel = (id: Id) => finance().cancelPayment(id, { reason: "إيصال خاطئ" }, key());
  const refund = (id: Id, amountMinor: number) => finance().refundPayment(id, { amountMinor, reason: "انسحاب ابن" }, key());
  const give = (amountMinor: number) =>
    finance().addDiscount(
      { chargeId: charge().id, kind: "manual", inputMode: "amount", amountMinor, percent: null, presetId: null, reason: "خصم استثنائي" },
      key(),
    );

  const one = async (sql: string, values: unknown[] = []) => Number((await raw().query(sql, values)).rows[0]?.n ?? 0);
  /** What the ledger and the allocations still hold of a receipt. */
  const held = async (id: Id) => ({
    ledger: await one("select sum(case direction when 'in' then amount_minor else -amount_minor end) as n from cash_movements where source_id = $1", [id]),
    allocated: await one("select sum(amount_minor) as n from payment_allocations where payment_id = $1", [id]),
  });
  const statusOf = async (id: Id) => (await raw().query("select status from payments where id = $1", [id])).rows[0].status as Payment["status"];

  /** Until this many requests wait on a lock in this database. */
  const blocked = async (n: number) => {
    for (let i = 0; i < 200; i++) {
      if ((await one("select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")) >= n) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error("the requests never waited on a lock");
  };
  /** Starts the requests while another transaction holds a row, does `during` in it, and lets them go together. */
  const together = async (sql: string, id: Id, start: () => Promise<unknown>[], during?: (c: pg.PoolClient) => Promise<unknown>) => {
    const holder = await raw().connect();
    try {
      await holder.query("begin");
      await holder.query(sql, [id]);
      const calls = start();
      const all = Promise.allSettled(calls);
      await blocked(calls.length);
      await during?.(holder);
      await holder.query("commit");
      return await all;
    } finally {
      holder.release();
    }
  };
  const FAMILY = "select id from family_accounts where id = $1 for update";
  const outcome = (all: PromiseSettledResult<unknown>[]) => ({
    ok: all.filter((r) => r.status === "fulfilled").length,
    codes: all.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code: string }).code] : [])),
  });

  const closeDay = (q: pg.Pool | pg.PoolClient, date: string) =>
    q.query(
      `insert into cash_day_closings (cashbox_id, branch_id, date, currency, opening_minor, expected_minor, counted_minor, difference_minor, carried_minor, summary, closed_by)
       select id, branch_id, $2, currency, 0, 0, 0, 0, 0, '{}', $3 from cashboxes where id = $1`,
      [box().id, date, h.seed.users.owner],
    );

  describe("two at once", () => {
    it("a cancellation and a refund of one receipt: one of them, and the ledger agrees with it", async () => {
      const p = await pay(5000);
      const all = await together(FAMILY, family(), () => [cancel(p.id), refund(p.id, 2000)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      const cancelled = (await statusOf(p.id)) === "cancelled";
      expect(await one("select count(*) as n from payment_refunds where payment_id = $1", [p.id])).toBe(cancelled ? 0 : 1);
      expect(await held(p.id)).toEqual(cancelled ? { ledger: 0, allocated: 0 } : { ledger: 3000, allocated: 3000 });
    });

    it("the same receipt cancelled twice gives its money back once", async () => {
      const before = await left();
      const p = await pay(5000);
      const all = await together(FAMILY, family(), () => [cancel(p.id), cancel(p.id)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await held(p.id)).toEqual({ ledger: 0, allocated: 0 });
      expect(await left()).toBe(before);
    });

    it("two refunds never give back more than the receipt holds", async () => {
      const p = await pay(5000);
      const all = await together(FAMILY, family(), () => [refund(p.id, 3000), refund(p.id, 3000)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["validation"] });
      expect(await held(p.id)).toEqual({ ledger: 2000, allocated: 2000 });
    });

    it("a payment of all that is left and a discount: never more paid than required", async () => {
      await h.arrange.financePolicy({ refundPolicy: "none" });
      const all = [await left()];
      const results = await together(FAMILY, family(), () => [pay(all[0]!), give(1000)]);
      expect(outcome(results)).toEqual({ ok: 1, codes: ["validation"] });
      const s = await summary();
      expect(s.paidMinor).toBeLessThanOrEqual(s.netMinor);
    });

    it("one discount cancelled twice is given back once", async () => {
      const before = await left();
      const d = await give(1000);
      const undo = () => finance().cancelDiscount(d.id, { reason: "مُنح خطأً" }, key());
      const all = await together(FAMILY, family(), () => [undo(), undo()]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await left()).toBe(before);
    });

    it("the day closed while a cancellation waits: the collector is refused, as after any closing", async () => {
      await h.as("financeAffairs");
      const p = await pay(5000);
      const all = await together(
        "select id from cashboxes where id = $1 for update",
        box().id,
        () => [cancel(p.id)],
        (c) => closeDay(c, SEED_TODAY),
      );
      expect(outcome(all)).toEqual({ ok: 0, codes: ["forbidden"] });
      expect(await statusOf(p.id)).toBe("approved");
    });
  });

  describe("the payer changes while the request waits", () => {
    const leaves = (c: pg.PoolClient) => c.query("update student_guardians set is_payer = false where student_id = $1", [charge().studentId]);
    it.each([
      ["a discount", () => give(1000)],
      ["cancelling the fees", () => finance().cancelCharge(charge().id, { reason: "سُجّلت خطأً" }, key())],
    ])("%s is refused: the charge is frozen by then", async (_what, start) => {
      const all = await together(FAMILY, family(), () => [start()], leaves);
      expect(outcome(all)).toEqual({ ok: 0, codes: ["conflict"] });
      expect((all[0] as PromiseRejectedResult).reason).toMatchObject({ message: expect.stringContaining("ولي أمر سابق") as string });
    });

    it("cancelling a discount is refused too", async () => {
      const d = await give(1000);
      const all = await together(FAMILY, family(), () => [finance().cancelDiscount(d.id, { reason: "مُنح خطأً" }, key())], leaves);
      expect(outcome(all)).toEqual({ ok: 0, codes: ["conflict"] });
      expect(await one("select count(*) as n from charge_adjustments where reverses_adjustment_id = $1", [d.id])).toBe(0);
    });
  });

  it("the policies saved while a Bankak payment writes its rate: neither undoes the other", async () => {
    const school = async () => (await raw().query("select id, finance_policy as p from school_settings")).rows[0] as { id: Id; p: Record<string, unknown> };
    const { id } = await school();
    const all = await together(
      "select id from school_settings where id = $1 for update",
      id,
      () => [h.services.financeSettings.updatePolicy({ refundPolicy: "none" })],
      (c) => c.query(`update school_settings set finance_policy = jsonb_set(finance_policy, '{lastBankakRate}', '"777"')`),
    );
    expect(outcome(all)).toEqual({ ok: 1, codes: [] });
    expect((await school()).p).toMatchObject({ refundPolicy: "none", lastBankakRate: "777" });
  });

  describe("a day already closed", () => {
    it("today: no cash goes out, whoever asks; a transfer still can", async () => {
      const cash = await pay(5000);
      const transfer = await pay(4000, "bank_transfer");
      await closeDay(raw(), SEED_TODAY);
      for (const undo of [() => cancel(cash.id), () => refund(cash.id, 1000)])
        await expect(undo()).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("صندوق اليوم مقفل") as string });
      expect(await held(cash.id)).toEqual({ ledger: 5000, allocated: 5000 });
      await cancel(transfer.id);
      expect(await held(transfer.id)).toEqual({ ledger: 0, allocated: 0 });
    });
  });

  describe("a failure in the middle changes nothing, and it works afterwards", () => {
    const TABLES = [
      "payments", "payment_allocations", "payment_refunds", "cash_movements", "charge_adjustments", "charges",
      "discount_suggestion_dismissals", "idempotency_keys", "audit_logs",
    ];
    const written = () => Promise.all(TABLES.map(async (t) => [t, (await raw().query(`select * from ${t} order by 1, 2`)).rows]));
    const breaking = async (table: string, run: () => Promise<unknown>) => {
      const before = await written();
      await raw().query("create function test_fail() returns trigger language plpgsql as $$ begin raise exception 'broken on purpose'; end $$");
      await raw().query(`create trigger test_fail before insert on ${table} for each row execute function test_fail()`);
      await expect(run()).rejects.toMatchObject({ code: "network" });
      expect(await written()).toEqual(before);
      await raw().query(`drop trigger test_fail on ${table}`);
      await run();
    };

    it.each(["cash_movements", "audit_logs"])("cancelling a receipt, at %s", async (table) => {
      const p = await pay(5000);
      await breaking(table, () => cancel(p.id));
      expect(await held(p.id)).toEqual({ ledger: 0, allocated: 0 });
    });

    it.each(["cash_movements", "audit_logs"])("giving money back, at %s", async (table) => {
      const p = await pay(5000);
      await breaking(table, () => refund(p.id, 5000));
      expect(await statusOf(p.id)).toBe("refunded");
    });

    it("cancelling a sibling discount, at the log", async () => {
      const preset = h.seed.db.discountPresets.find((p) => p.siblingOrderAtLeast !== null)!;
      const d = await finance().addDiscount(
        { chargeId: charge().id, kind: "sibling", inputMode: "amount", amountMinor: 1000, percent: null, presetId: preset.id, reason: "خصم إخوة" },
        key(),
      );
      await breaking("audit_logs", () => finance().cancelDiscount(d.id, { reason: "مُنح خطأً" }, key()));
      expect(await one("select count(*) as n from discount_suggestion_dismissals")).toBe(1);
    });
  });

  describe("what the database refuses by itself", () => {
    it("a reversal that does not match its discount, or a second one", async () => {
      const d = await give(1000);
      const reverse = (amount: number, kind = "manual") =>
        raw().query(
          `insert into charge_adjustments (charge_id, kind, amount_minor, reason, reverses_adjustment_id, created_by)
           values ($1, $2, $3, 'إلغاء', $4, $5)`,
          [d.chargeId, kind, amount, d.id, h.seed.users.owner],
        );
      await expect(reverse(999)).rejects.toMatchObject({ hint: "tabshora:immutable" });
      await expect(reverse(1000, "scholarship")).rejects.toMatchObject({ hint: "tabshora:immutable" });
      await expect(reverse(-1000)).rejects.toMatchObject({ hint: "tabshora:immutable" });
      await reverse(1000);
      await expect(reverse(1000)).rejects.toMatchObject({ code: "23505" });
    });

    it("a cancelled receipt that comes back to life, and an edited refund", async () => {
      const p = await pay(5000);
      await cancel(p.id);
      await expect(raw().query("update payments set status = 'approved' where id = $1", [p.id])).rejects.toMatchObject({ hint: "tabshora:immutable" });
      const q = await pay(5000);
      await refund(q.id, 1000);
      await expect(raw().query("update payment_refunds set amount_minor = 1")).rejects.toMatchObject({ hint: "tabshora:immutable" });
    });
  });
});
