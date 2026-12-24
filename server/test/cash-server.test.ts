/**
 * What only the server can show for the expenses (B3-2): two requests on one
 * expense or category at once, a failure in the middle, and what the database
 * itself refuses. The rules both sides share are in
 * src/services/mock/cash.parity.test.ts.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import type { Expense, Id, UpdateExpenseInput } from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { outcome, races } from "./support/race";

const make = parityTargets[0]![1];
type ServerParity = Parity & { rawPool: pg.Pool };

describe("the expenses on the server", () => {
  let h: ServerParity;
  const raw = () => h.rawPool;
  const { inTurn } = races(raw);
  const cash = () => h.services.cash;
  const key = () => crypto.randomUUID();

  beforeEach(async () => {
    h = (await make()) as ServerParity;
    await h.as("owner");
  });
  afterEach(() => h.close());

  const box = () => h.seed.db.cashboxes.find((b) => b.branchId === h.seed.scenarios.branches.riyadh)!;
  const category = (i = 0) => h.seed.db.expenseCategories.filter((c) => c.archivedAt === null)[i]!.id;
  const spend = (amountMinor = 700, method: Expense["method"] = "cash", categoryId = category()) =>
    cash().createExpense({ branchId: box().branchId, categoryId, amountMinor, description: "شراء أدوات", method, date: SEED_TODAY }, key());
  const edit = (e: Expense, over: Partial<UpdateExpenseInput>) =>
    cash().updateExpense(e.id, { categoryId: e.categoryId, amountMinor: e.amountMinor, description: e.description, method: e.method, date: e.date, ...over }, key());
  const cancel = (e: Expense) => cash().cancelExpense(e.id, { reason: "سُجّل خطأً" }, key());
  const one = async (sql: string, values: unknown[] = []) => Number((await raw().query(sql, values)).rows[0]?.n ?? 0);
  /** The cash of the branch, from the ledger itself. */
  const cashHeld = () =>
    one("select sum(case direction when 'in' then amount_minor else -amount_minor end) as n from cash_movements where cashbox_id = $1 and method = 'cash'", [box().id]);
  const heldBy = (id: Id) =>
    one("select sum(case direction when 'in' then amount_minor else -amount_minor end) as n from cash_movements where source_id = $1", [id]);
  describe("one expense, two requests", () => {
    const EXPENSE = "select id from expenses where id = $1 for update";
    const movements = (id: Id) => one("select count(*) as n from cash_movements where source_id = $1", [id]);

    it("edited twice: the last one stands and each amount is undone once", async () => {
      const e = await spend(700);
      const before = await cashHeld();
      const all = await inTurn(EXPENSE, e.id, [() => edit(e, { amountMinor: 900 }), () => edit(e, { amountMinor: 1100 })]);
      expect(outcome(all)).toEqual({ ok: 2, codes: [] });
      expect(await heldBy(e.id)).toBe(-1100);
      expect(await movements(e.id)).toBe(5);
      expect(await cashHeld()).toBe(before - 400);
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
    const TABLES = ["cash_movements", "expenses", "expense_categories", "idempotency_keys", "audit_logs"];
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
