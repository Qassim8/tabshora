/**
 * What only the server can show for receiving a payment (B3-1): two at once,
 * a failure in the middle, the public code never written down, the form's key
 * after its row is gone, and the keys checked before the server starts. The
 * rules both sides share are in src/services/mock/payments.parity.test.ts and
 * bankak.parity.test.ts.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import type { CreatePaymentInput, Id } from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { assertReceiptKeys } from "../src/services/payments/bootGuard";
import { receiptTokenHash } from "../src/services/payments/token";
import type { Fixture } from "./support/appFixture";
import { RECEIPT_KEYS } from "./support/appFixture";

const make = parityTargets[0]![1];
type ServerParity = Parity & { rawPool: pg.Pool; fixture: Fixture };

describe("receiving a payment on the server", () => {
  let h: ServerParity;
  const raw = () => h.rawPool;
  const pay = (input: CreatePaymentInput) => h.services.finance.createPayment(input);

  beforeEach(async () => {
    h = (await make()) as ServerParity;
    await h.as("financeAffairs");
  });
  afterEach(() => h.close());

  const chargeOf = (family: Id) =>
    h.seed.db.charges.find((c) => c.familyAccountId === family && c.academicYearId === h.seed.scenarios.currentYear && c.lifecycle === "active")!;
  const family = () => h.seed.scenarios.families.threeKids;
  const leftOn = async (id: Id) =>
    (await h.services.finance.getFamily(id, h.seed.scenarios.currentYear)).summaries[0]!.remainingMinor;
  /** Another payer of the same branch with something left. */
  const other = async () => {
    for (const f of Object.values(h.seed.scenarios.families))
      if (f !== family() && chargeOf(f)?.branchId === chargeOf(family()).branchId && (await leftOn(f)) > 10_000) return f;
    throw new Error("seed: no second payer in the branch");
  };
  const cash = (id: Id, amountMinor: number): CreatePaymentInput => {
    const c = chargeOf(id);
    const box = h.seed.db.cashboxes.find((b) => b.branchId === c.branchId && b.currency === c.currency)!;
    return {
      idempotencyKey: crypto.randomUUID(), familyAccountId: id, cashboxId: box.id, currency: c.currency, receivedOn: SEED_TODAY, notes: null,
      lines: [{ method: "cash", currency: c.currency, amountMinor, reference: null }], totalMinor: amountMinor, approve: true,
    };
  };
  const bankak = (id: Id, reference: string): CreatePaymentInput => {
    const base = cash(id, 1000);
    return {
      ...base,
      lines: [{ method: "bankak_sdg", currency: base.currency, amountMinor: 1000, reference, foreign: { currency: "SDG", amountMinor: 600_000, rate: "600" } }],
    };
  };

  /** Every table a payment writes, as rows; to compare before and after. */
  const TABLES = ["payments", "payment_lines", "payment_allocations", "cash_movements", "receipt_counters", "idempotency_keys", "audit_logs"];
  const written = async () =>
    Promise.all(TABLES.map(async (t) => [t, (await raw().query(`select * from ${t} order by 1, 2`)).rows]));

  /** Until this many requests wait on a lock in this database. */
  const blocked = async (n: number) => {
    for (let i = 0; i < 200; i++) {
      const r = await raw().query(
        "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
      if (Number(r.rows[0]?.n) >= n) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error("the requests never waited on a lock");
  };
  /** Starts the requests while another transaction holds these rows, and lets them go together. */
  const together = async (sql: string, values: unknown[], n: number, start: () => Promise<unknown>[]) => {
    const holder = await raw().connect();
    try {
      await holder.query("begin");
      await holder.query(sql, values);
      const all = Promise.allSettled(start());
      await blocked(n);
      await holder.query("commit");
      return await all;
    } finally {
      holder.release();
    }
  };
  const seqOf = (n: string | null) => Number((n ?? "").split("-").at(-1));

  it("two payments of one payer at once never take more than what is left", async () => {
    const left = await leftOn(family());
    const most = left - 1000;
    const results = await together("select id from family_accounts where id = $1 for update", [family()], 2, () => [
      pay(cash(family(), most)),
      pay(cash(family(), most)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "validation" });
    expect(await leftOn(family())).toBe(1000);
  });

  it("two payers in one branch at once take two numbers in a row", async () => {
    const second = await other();
    const first = await pay(cash(family(), 1000));
    const results = await together("select 1 from receipt_counters for update", [], 2, () => [pay(cash(family(), 1000)), pay(cash(second, 1000))]);
    const numbers = results.map((r) => seqOf((r as PromiseFulfilledResult<{ number: string | null }>).value.number)).sort((a, b) => a - b);
    expect(numbers).toEqual([seqOf(first.number) + 1, seqOf(first.number) + 2]);
  });

  it("one Bankak number from two requests at once is taken by one of them", async () => {
    const second = await other();
    const results = await together(
      "select id from family_accounts where id = any($1::uuid[]) for update",
      [[family(), second]],
      2,
      () => [pay(bankak(family(), "FT 900-1")), pay(bankak(second, "ft9001"))],
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({
      code: "conflict",
      message: expect.stringContaining("بنكك") as string,
    });
    expect((await raw().query("select count(*)::int as n from payments where bankak_reference = 'FT9001'")).rows[0].n).toBe(1);
  });

  it.each([
    ["the cash ledger", "cash_movements"],
    ["the log", "audit_logs"],
  ])("a failure at %s leaves no receipt, burns no number, and the same key works again", async (_what, table) => {
    const input = cash(family(), 1000);
    const before = await written();
    await raw().query("create function test_fail() returns trigger language plpgsql as $$ begin raise exception 'broken on purpose'; end $$");
    await raw().query(`create trigger test_fail before insert on ${table} for each row execute function test_fail()`);
    await expect(pay(input)).rejects.toMatchObject({ code: "network" });
    expect(await written()).toEqual(before);
    await raw().query(`drop trigger test_fail on ${table}`);
    const counter = async () =>
      Number((await raw().query("select coalesce(max(sequence_no), 0) as n from payments where branch_id = $1 and academic_year_id = $2", [
        chargeOf(family()).branchId, h.seed.scenarios.currentYear,
      ])).rows[0].n);
    const last = await counter();
    expect(seqOf((await pay(input)).number)).toBe(last + 1);
  });

  it("the public code is written nowhere: not on the receipt, the log, the saved answer or the server's log", async () => {
    const p = await pay(cash(family(), 1000));
    const token = p.verificationToken ?? "";
    expect(token).toHaveLength(23);
    const tables = await raw().query<{ name: string }>(
      "select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
    );
    for (const { name } of tables.rows)
      expect((await raw().query(`select count(*)::int as n from "${name}" x where x::text like '%' || $1 || '%'`, [token])).rows[0].n, name).toBe(0);
    expect(h.fixture.logs.join("")).not.toContain(token);
    const { rows } = await raw().query("select verification_token_hash as hash from payments where id = $1", [p.id]);
    expect(receiptTokenHash(token).equals(rows[0].hash)).toBe(true);
  });

  it("the form's key still answers with its receipt after its own row is cleaned up, and only to its sender", async () => {
    const input = cash(family(), 1000);
    const first = await pay(input);
    await raw().query("delete from idempotency_keys");
    const before = (await raw().query("select count(*)::int as n from payments")).rows[0].n;
    const again = await pay(input);
    expect(again).toEqual(first);
    expect((await raw().query("select count(*)::int as n from payments")).rows[0].n).toBe(before);
    await raw().query("delete from idempotency_keys");
    await h.as("accountant");
    await expect(pay(input)).rejects.toMatchObject({ code: "conflict" });
  });

  describe("the receipt keys before the server starts", () => {
    const own = () => new Map([[1, RECEIPT_KEYS.slice("v1:".length)]]);
    const check = (keys: Map<number, string>) => assertReceiptKeys(h.fixture.db, keys);
    const fresh = () => crypto.randomBytes(48).toString("base64url");

    it("passes with the keys the receipts were made with, and with a newer one beside them", async () => {
      await expect(check(own())).resolves.toBeUndefined();
      await expect(check(own().set(2, fresh()))).resolves.toBeUndefined();
    });

    it("refuses when a version in use is missing, and names it", async () => {
      await expect(check(new Map([[2, fresh()]]))).rejects.toThrow(/ينقصه الإصدار v1/);
    });

    it("refuses when a version's value was replaced, and never prints a key", async () => {
      const wrong = fresh();
      const error = (await check(new Map([[1, wrong]])).catch((e: unknown) => e)) as Error;
      expect(error.message).toMatch(/قيمة المفتاح v1/);
      expect(error.message).not.toContain(wrong);
    });
  });
});
