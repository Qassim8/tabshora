/**
 * What only the server can show for the cash day (B3-2): a payment, an expense
 * or a reopening at the same moment as a closing, a failure in the middle, and
 * what the database itself refuses. The rules both sides share are in
 * src/services/mock/cash.parity.test.ts.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import type { CreatePaymentInput, Expense, Id, IsoDate, UpdateExpenseInput } from "@/shared/schemas";
import { addDays } from "@/shared/dates";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { closeThrough, outcome, races } from "./support/race";

const make = parityTargets[0]![1];
type ServerParity = Parity & { rawPool: pg.Pool };
const YESTERDAY = addDays(SEED_TODAY, -1);
const BOX = "select id from cashboxes where id = $1 for update";

describe("the cash day on the server", () => {
  let h: ServerParity;
  const raw = () => h.rawPool;
  const { inTurn } = races(raw);
  const cash = () => h.services.cash;
  const key = () => crypto.randomUUID();

  beforeEach(async () => {
    h = (await make()) as ServerParity;
    await h.as("owner");
    // Every day before today is closed; today is open.
    await closeThrough(h.services, box().id, YESTERDAY);
  });
  afterEach(() => h.close());

  const box = () => h.seed.db.cashboxes.find((b) => b.branchId === h.seed.scenarios.branches.riyadh)!;
  const category = (i = 0) => h.seed.db.expenseCategories.filter((c) => c.archivedAt === null)[i]!.id;
  const payment = (amountMinor: number): CreatePaymentInput => ({
    idempotencyKey: key(), familyAccountId: h.seed.scenarios.families.threeKids, cashboxId: box().id, currency: box().currency, receivedOn: SEED_TODAY,
    notes: null, approve: true, lines: [{ method: "cash", currency: box().currency, amountMinor, reference: null, attachmentId: null }],
  });
  const pay = (amountMinor = 5000) => h.services.finance.createPayment(payment(amountMinor));
  const spend = (amountMinor = 700, method: Expense["method"] = "cash", categoryId = category()) =>
    cash().createExpense({ cashboxId: box().id, categoryId, amountMinor, description: "شراء أدوات", method, date: SEED_TODAY }, key());
  const edit = (e: Expense, over: Partial<UpdateExpenseInput>) =>
    cash().updateExpense(e.id, { categoryId: e.categoryId, amountMinor: e.amountMinor, description: e.description, method: e.method, date: e.date, ...over }, key());
  const cancel = (e: Expense) => cash().cancelExpense(e.id, { reason: "سُجّل خطأً" }, key());
  const due = async (date: IsoDate = SEED_TODAY) => (await cash().getDay({ cashboxId: box().id, date })).summary.expectedMinor;
  /** Closes today on this count; a difference is explained. */
  const close = (countedMinor: number, k = key()) =>
    cash().closeDay({ cashboxId: box().id, date: SEED_TODAY, countedMinor, notes: "عدّ آخر اليوم" }, k);
  const reopen = (id: Id) => cash().reopenDay(id, { reason: "نسينا مبلغاً" }, key());

  const one = async (sql: string, values: unknown[] = []) => Number((await raw().query(sql, values)).rows[0]?.n ?? 0);
  const liveClosings = (date: IsoDate = SEED_TODAY) =>
    one("select count(*) as n from cash_day_closings where cashbox_id = $1 and date = $2 and reopened_at is null", [box().id, date]);
  /** Cash written on a day, from the ledger itself. */
  const ledger = (date: IsoDate = SEED_TODAY) =>
    one(
      "select sum(case direction when 'in' then amount_minor else -amount_minor end) as n from cash_movements where cashbox_id = $1 and method = 'cash' and occurred_on = $2",
      [box().id, date],
    );
  const heldBy = (id: Id) =>
    one("select sum(case direction when 'in' then amount_minor else -amount_minor end) as n from cash_movements where source_id = $1", [id]);
  /** The frozen figures of today's closing are the ledger's, to the last unit. */
  const closingAgrees = async () => {
    const { rows } = await raw().query<{ opening: string; expected: string; summary: { expectedMinor: number } }>(
      "select opening_minor as opening, expected_minor as expected, summary from cash_day_closings where cashbox_id = $1 and date = $2 and reopened_at is null",
      [box().id, SEED_TODAY],
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.expected)).toBe(Number(rows[0]!.opening) + (await ledger()));
    expect(rows[0]!.summary.expectedMinor).toBe(Number(rows[0]!.expected));
  };

  describe("cash and the closing of its day at once", () => {
    it("the closing first: the payment is refused and leaves nothing", async () => {
      const before = await due();
      const payments = await one("select count(*) as n from payments");
      const all = await inTurn(BOX, box().id, [() => close(before), () => pay()]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["validation"] });
      expect(await one("select count(*) as n from payments")).toBe(payments);
      await closingAgrees();
      expect(await due()).toBe(before);
    });

    it("the payment first: the closing counts it", async () => {
      const before = await due();
      const all = await inTurn(BOX, box().id, [() => pay(5000), () => close(before)]);
      expect(outcome(all)).toEqual({ ok: 2, codes: [] });
      await closingAgrees();
      expect(await due()).toBe(before + 5000);
      expect(await one("select difference_minor as n from cash_day_closings where cashbox_id = $1 and date = $2", [box().id, SEED_TODAY])).toBe(-5000);
    });

    it("left to chance, whoever wins: the closing and the ledger still agree", async () => {
      const before = await due();
      const all = await Promise.allSettled([pay(100), close(before), pay(200), spend(50)]);
      expect(all[1]!.status).toBe("fulfilled");
      for (const code of outcome(all).codes) expect(code).toBe("validation");
      await closingAgrees();
      const accepted = [100, 0, 200, -50].reduce((sum, v, i) => sum + (all[i]!.status === "fulfilled" ? v : 0), 0);
      expect(await due()).toBe(before + accepted);
    });

    it("an expense after the closing is refused; a transfer is not cash and goes through", async () => {
      const before = await due();
      const all = await inTurn(BOX, box().id, [() => close(before), () => spend(700), () => spend(300, "bank_transfer")]);
      expect(outcome(all)).toEqual({ ok: 2, codes: ["validation"] });
      await closingAgrees();
    });

    it.each(["cash", "bank_transfer"] as const)("an edit (%s) that waited for the closing finds the day closed", async (method) => {
      const e = await spend(700, method);
      const now = await due();
      const all = await inTurn(BOX, box().id, [() => close(now), () => edit(e, { amountMinor: 900 })]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await heldBy(e.id)).toBe(-700);
      await closingAgrees();
    });
  });

  describe("closing and reopening at once", () => {
    it("two closings of one day: one of them", async () => {
      const now = await due();
      const all = await inTurn(BOX, box().id, [() => close(now), () => close(now)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect((all[1] as PromiseRejectedResult).reason).toMatchObject({ message: "هذا اليوم مقفل من قبل" });
      expect(await liveClosings()).toBe(1);
      expect(await one("select count(*) as n from audit_logs where action = 'cash.close' and after->>'date' = $1", [SEED_TODAY])).toBe(1);
    });

    it("the same form sent twice closes once and answers both", async () => {
      const [now, k] = [await due(), key()];
      const [a, b] = await Promise.all([close(now, k), close(now, k)]);
      expect(b).toEqual(a);
      expect(await liveClosings()).toBe(1);
    });

    it("the reopening first: the payment enters the day again", async () => {
      const closing = await close(await due());
      const all = await inTurn(BOX, box().id, [() => reopen(closing.id), () => pay(5000)]);
      expect(outcome(all)).toEqual({ ok: 2, codes: [] });
      expect(await liveClosings()).toBe(0);
      expect(await due()).toBe(closing.expectedMinor + 5000);
      // The first closing stays as it was frozen.
      expect(await one("select expected_minor as n from cash_day_closings where id = $1", [closing.id])).toBe(closing.expectedMinor);
    });

    it("the payment first: refused, and the day reopens without it", async () => {
      const closing = await close(await due());
      const all = await inTurn(BOX, box().id, [() => pay(5000), () => reopen(closing.id)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["validation"] });
      expect(await liveClosings()).toBe(0);
      expect(await due()).toBe(closing.expectedMinor);
    });

    it("two reopenings of one day: one of them", async () => {
      const closing = await close(await due());
      const all = await inTurn(BOX, box().id, [() => reopen(closing.id), () => reopen(closing.id)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await one("select count(*) as n from audit_logs where action = 'cash.reopen' and entity_id = $1", [closing.id])).toBe(1);
    });

    it("yesterday reopened while today closes: the days stay in order whoever is first", async () => {
      await pay(5000);
      const closingOn = async (date: IsoDate) =>
        (await raw().query<{ id: Id }>("select id from cash_day_closings where cashbox_id = $1 and date = $2 and reopened_at is null", [box().id, date])).rows[0]!.id;
      const yesterday = await closingOn(YESTERDAY);
      const now = await due();
      const all = await inTurn(BOX, box().id, [() => close(now), () => reopen(yesterday)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await liveClosings()).toBe(1);

      await reopen(await closingOn(SEED_TODAY));
      const other = await inTurn(BOX, box().id, [() => reopen(yesterday), () => close(now)]);
      expect(outcome(other)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await liveClosings()).toBe(0);
    });
  });

  describe("one expense, two requests", () => {
    const EXPENSE = "select id from expenses where id = $1 for update";
    const movements = (id: Id) => one("select count(*) as n from cash_movements where source_id = $1", [id]);

    it("edited twice: the last one stands and each amount is undone once", async () => {
      const e = await spend(700);
      const before = await due();
      const all = await inTurn(EXPENSE, e.id, [() => edit(e, { amountMinor: 900 }), () => edit(e, { amountMinor: 1100 })]);
      expect(outcome(all)).toEqual({ ok: 2, codes: [] });
      expect(await heldBy(e.id)).toBe(-1100);
      expect(await movements(e.id)).toBe(5);
      expect(await due()).toBe(before - 400);
    });

    it("cancelled while an edit waits: the edit is refused", async () => {
      const e = await spend(700);
      const all = await inTurn(EXPENSE, e.id, [() => cancel(e), () => edit(e, { amountMinor: 900 })]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await heldBy(e.id)).toBe(0);
    });

    it("edited while a cancellation waits: what it became is given back", async () => {
      const e = await spend(700);
      const all = await inTurn(EXPENSE, e.id, [() => edit(e, { amountMinor: 900 }), () => cancel(e)]);
      expect(outcome(all)).toEqual({ ok: 2, codes: [] });
      expect(await heldBy(e.id)).toBe(0);
      expect(await movements(e.id)).toBe(4);
    });

    it("cancelled twice: the money comes back once", async () => {
      const e = await spend(700);
      const all = await inTurn(EXPENSE, e.id, [() => cancel(e), () => cancel(e)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await movements(e.id)).toBe(2);
    });
  });

  describe("categories at once", () => {
    const CATEGORY = "select id from expense_categories where id = $1 for update";

    it("switched off while an expense waits: the expense is refused", async () => {
      const id = category();
      const all = await inTurn(CATEGORY, id, [() => cash().setExpenseCategoryActive(id, false), () => spend(700, "cash", id)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["validation"] });
    });

    it("used while its deletion waits: it stays", async () => {
      const c = await cash().createExpenseCategory({ name: "ضيافة الاجتماعات" });
      const all = await inTurn(CATEGORY, c.id, [() => spend(700, "cash", c.id), () => cash().deleteExpenseCategory(c.id)]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      expect(await one("select count(*) as n from expense_categories where id = $1", [c.id])).toBe(1);
    });

    it("the same name twice at once: one, and the other is told why", async () => {
      const add = () => cash().createExpenseCategory({ name: "ضيافة الاجتماعات" });
      const all = await Promise.allSettled([add(), add()]);
      expect(outcome(all)).toEqual({ ok: 1, codes: ["conflict"] });
      const refused = all.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(refused.reason).toMatchObject({ message: "يوجد تصنيف بهذا الاسم" });
    });
  });

  describe("a failure in the middle changes nothing, and it works afterwards", () => {
    const TABLES = ["cash_day_closings", "cash_movements", "expenses", "expense_categories", "idempotency_keys", "audit_logs"];
    const written = () => Promise.all(TABLES.map(async (t) => [t, (await raw().query(`select * from ${t} order by 1, 2`)).rows]));
    /** Fails the write after it reached the table: everything before it was already written. */
    const breaking = async (table: string, run: () => Promise<unknown>, when = "true") => {
      const before = await written();
      await raw().query("create or replace function test_fail() returns trigger language plpgsql as $$ begin raise exception 'broken on purpose'; end $$");
      await raw().query(`create trigger test_fail after insert on ${table} for each row when (${when}) execute function test_fail()`);
      await expect(run()).rejects.toMatchObject({ code: "network" });
      expect(await written()).toEqual(before);
      await raw().query(`drop trigger test_fail on ${table}`);
      await run();
    };

    it("closing, at the log, with the same key afterwards", async () => {
      const [now, k] = [await due(), key()];
      await breaking("audit_logs", () => close(now, k));
      expect(await liveClosings()).toBe(1);
      await closingAgrees();
    });

    it("reopening, at the log", async () => {
      const closing = await close(await due());
      await breaking("audit_logs", () => reopen(closing.id));
      expect(await liveClosings()).toBe(0);
    });

    it.each([
      ["the reversal", "new.kind = 'expense_reversal'"],
      ["the new amount", "new.kind = 'expense'"],
    ])("editing an expense, at %s", async (_what, when) => {
      const e = await spend(700);
      await breaking("cash_movements", () => edit(e, { amountMinor: 900 }), when);
      expect(await heldBy(e.id)).toBe(-900);
    });

    it("adding and cancelling an expense, at the log", async () => {
      await breaking("audit_logs", () => spend(700));
      const e = await spend(700);
      await breaking("audit_logs", () => cancel(e));
      expect(await heldBy(e.id)).toBe(0);
    });
  });

  describe("what the database refuses by itself", () => {
    const IMMUTABLE = { hint: "tabshora:immutable" };

    it("a closing never changes, is not deleted, and reopens once", async () => {
      const { id } = await close(await due());
      const set = (what: string) => raw().query(`update cash_day_closings set ${what} where id = $1`, [id]);
      for (const what of [
        "counted_minor = counted_minor + 1, difference_minor = difference_minor + 1, carried_minor = carried_minor + 1",
        "summary = '{}'",
        "date = date - 1",
        "notes = 'غيره'",
        "closed_at = now()",
      ])
        await expect(set(what), what).rejects.toMatchObject(IMMUTABLE);
      await expect(raw().query("delete from cash_day_closings where id = $1", [id])).rejects.toMatchObject(IMMUTABLE);
      await reopen(id);
      await expect(set("reopen_reason = 'سبب آخر'")).rejects.toMatchObject(IMMUTABLE);
      await expect(set("reopened_at = null, reopened_by = null, reopen_reason = null")).rejects.toMatchObject(IMMUTABLE);
    });

    it("a second live closing of one day", async () => {
      const { id } = await close(await due());
      await expect(
        raw().query(
          `insert into cash_day_closings (cashbox_id, branch_id, date, currency, opening_minor, expected_minor, counted_minor, difference_minor, handed_over_minor, carried_minor, summary, closed_by)
           select cashbox_id, branch_id, date, currency, opening_minor, expected_minor, counted_minor, difference_minor, handed_over_minor, carried_minor, summary, closed_by
             from cash_day_closings where id = $1`,
          [id],
        ),
      ).rejects.toMatchObject({ code: "23505" });
    });

    it("a second reversal of one movement, and an expense deleted by the application", async () => {
      const e = await spend(700);
      await cancel(e);
      await expect(
        raw().query(
          `insert into cash_movements (cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, source_id, occurred_on, reverses_movement_id, created_by)
           select cashbox_id, branch_id, direction, kind, method, amount_minor, currency, source_type, source_id, occurred_on, reverses_movement_id, created_by
             from cash_movements where source_id = $1 and kind = 'expense_reversal'`,
          [e.id],
        ),
      ).rejects.toMatchObject({ code: "23505", constraint: "cash_movements_reverses_idx" });
      const app = await raw().connect();
      try {
        await app.query("begin");
        await app.query("set local role tabshora_app");
        await expect(app.query("delete from expenses where id = $1", [e.id])).rejects.toMatchObject({ code: "42501" });
      } finally {
        await app.query("rollback");
        app.release();
      }
    });
  });
});
