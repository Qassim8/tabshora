import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import { AuditPayloadError, assertAuditSafe, writeAudit } from "../src/services/audit";
import { canonicalJson, hashRequest, idempotencyKeyOf, runIdempotent } from "../src/services/idempotency";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import { makeUser, startFixture, type Fixture } from "./support/appFixture";

let f: Fixture;
beforeAll(async () => {
  f = await startFixture();
  await f.t.owner.query("create table ledger (id uuid primary key default gen_random_uuid(), amount bigint not null)");
  await f.t.owner.query("grant select, insert, update on ledger to tabshora_app");
});
afterAll(async () => { await f.close(); });

const ledgerCount = async () => Number((await f.t.owner.query("select count(*) n from ledger")).rows[0].n);
const keyRows = async (userId: string) => (await f.t.owner.query("select * from idempotency_keys where user_id = $1", [userId])).rows;

/** A fake "create payment": writes one ledger row and answers 201. */
const createPayment = (amount: number, counter?: { n: number }) => async (tx: Parameters<Parameters<typeof runIdempotent>[2]>[0]) => {
  if (counter) counter.n += 1;
  const row = await tx.insertInto("ledger" as never).values({ amount } as never).returning("id" as never).executeTakeFirstOrThrow();
  return { status: 201, body: { id: (row as { id: string }).id, amount } };
};

const args = (userId: string, key: string, body: unknown) => ({ userId, key, route: "POST /payments", body, now: f.clock.now });

describe("Idempotency-Key (02-api §6)", () => {
  it("the first request runs and is stored; the same key and body replays the answer without running", async () => {
    const u = await makeUser(f);
    const key = randomUUID();
    const counter = { n: 0 };
    const first = await runIdempotent(f.db, args(u.id, key, { amount: 5 }), createPayment(5, counter));
    expect(first).toMatchObject({ status: 201, replayed: false });
    const again = await runIdempotent(f.db, args(u.id, key, { amount: 5 }), createPayment(5, counter));
    expect(again).toMatchObject({ status: 201, replayed: true });
    expect(again.body).toEqual(first.body);
    expect(counter.n).toBe(1);
    expect(await keyRows(u.id)).toHaveLength(1);
  });

  it("the same key with a different body is a 409 and nothing runs", async () => {
    const u = await makeUser(f);
    const key = randomUUID();
    await runIdempotent(f.db, args(u.id, key, { amount: 5 }), createPayment(5));
    const before = await ledgerCount();
    const err = await runIdempotent(f.db, args(u.id, key, { amount: 6 }), createPayment(6)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "conflict", message: "مفتاح منع التكرار مستخدم لطلب آخر" });
    expect(await ledgerCount()).toBe(before);
  });

  it("key order in the JSON body does not matter", async () => {
    const u = await makeUser(f);
    const key = randomUUID();
    await runIdempotent(f.db, args(u.id, key, { a: 1, b: { x: 1, y: [1, 2] } }), createPayment(1));
    const r = await runIdempotent(f.db, args(u.id, key, { b: { y: [1, 2], x: 1 }, a: 1 }), createPayment(1));
    expect(r.replayed).toBe(true);
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(hashRequest({ a: 1, b: 2 }).equals(hashRequest({ b: 2, a: 1 }))).toBe(true);
    expect(hashRequest({ a: 1 }).equals(hashRequest({ a: 2 }))).toBe(false);
  });

  it("the same key on another route is a conflict, not a replay", async () => {
    const u = await makeUser(f);
    const key = randomUUID();
    await runIdempotent(f.db, args(u.id, key, { amount: 5 }), createPayment(5));
    await expect(
      runIdempotent(f.db, { ...args(u.id, key, { amount: 5 }), route: "POST /expenses" }, createPayment(5)),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("concurrent requests with the same key leave exactly one row and one execution", async () => {
    const u = await makeUser(f);
    const key = randomUUID();
    const counter = { n: 0 };
    const before = await ledgerCount();
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        runIdempotent(f.db, args(u.id, key, { amount: 7 }), async (tx) => {
          await new Promise((r) => setTimeout(r, 80));
          return createPayment(7, counter)(tx);
        }),
      ),
    );
    expect(counter.n).toBe(1);
    expect(await ledgerCount()).toBe(before + 1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(results.map((r) => JSON.stringify(r.body))).size).toBe(1);
    expect(await keyRows(u.id)).toHaveLength(1);
  });

  it("a failed operation leaves no key, so the retry with the same key runs", async () => {
    const u = await makeUser(f);
    const key = randomUUID();
    const before = await ledgerCount();
    await expect(
      runIdempotent(f.db, args(u.id, key, { amount: 9 }), async (tx) => {
        await createPayment(9)(tx);
        throw new AppError("validation", "رفضت العملية");
      }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(await ledgerCount()).toBe(before);
    expect(await keyRows(u.id)).toHaveLength(0);
    const retry = await runIdempotent(f.db, args(u.id, key, { amount: 9 }), createPayment(9));
    expect(retry.replayed).toBe(false);
    expect(await ledgerCount()).toBe(before + 1);
  });

  it("the same key from two users does not collide", async () => {
    const a = await makeUser(f);
    const b = await makeUser(f);
    const key = randomUUID();
    const ra = await runIdempotent(f.db, args(a.id, key, { amount: 1 }), createPayment(1));
    const rb = await runIdempotent(f.db, args(b.id, key, { amount: 1 }), createPayment(1));
    expect([ra.replayed, rb.replayed]).toEqual([false, false]);
  });

  it("the header must be a uuid", () => {
    expect(() => idempotencyKeyOf(undefined)).toThrow(AppError);
    expect(() => idempotencyKeyOf("not-a-uuid")).toThrow(AppError);
    const k = randomUUID().toUpperCase();
    expect(idempotencyKeyOf(k)).toBe(k.toLowerCase());
  });

  it("keys expire after 7 days and only the maintenance role may delete them", async () => {
    const u = await makeUser(f);
    await runIdempotent(f.db, args(u.id, randomUUID(), { a: 1 }), createPayment(1));
    const { rows } = await f.t.owner.query("select expires_at, created_at from idempotency_keys where user_id = $1", [u.id]);
    expect(new Date(rows[0].expires_at).getTime() - new Date(rows[0].created_at).getTime()).toBe(7 * 86_400_000);
    const c = await f.t.owner.connect();
    try {
      await c.query("set role tabshora_maintenance");
      await expect(c.query("delete from idempotency_keys where expires_at < now()")).resolves.toBeTruthy();
    } finally {
      await c.query("reset role");
      c.release();
    }
  });
});

describe("audit log writer", () => {
  const entityId = () => randomUUID();

  it("writes who, what, where and the before and after, with the request id", async () => {
    const u = await makeUser(f);
    const id = entityId();
    const requestId = randomUUID();
    await writeAudit(f.db, {
      actorId: u.id, action: "branch.update", entityType: "branch", entityId: id,
      before: { name: "قبل" }, after: { name: "بعد", tags: ["a", "b"] }, reason: "تصحيح", requestId,
    });
    const { rows } = await f.t.owner.query("select * from audit_logs where entity_id = $1", [id]);
    expect(rows[0]).toMatchObject({ actor_id: u.id, action: "branch.update", entity_type: "branch", reason: "تصحيح", request_id: requestId, branch_id: null });
    expect(rows[0].before).toEqual({ name: "قبل" });
    expect(rows[0].after).toEqual({ name: "بعد", tags: ["a", "b"] });
  });

  it("refuses sensitive or identity fields at any depth, and writes nothing", async () => {
    const before = Number((await f.t.owner.query("select count(*) n from audit_logs")).rows[0].n);
    for (const payload of [
      { password: "x" }, { nested: { passwordHash: "x" } }, { list: [{ documentNumber: "1" }] },
      { token: "t" }, { health: "x" },
    ])
      await expect(
        writeAudit(f.db, { actorId: SYSTEM_USER_ID, action: "x", entityType: "y", entityId: entityId(), after: payload }),
      ).rejects.toBeInstanceOf(AuditPayloadError);
    expect(Number((await f.t.owner.query("select count(*) n from audit_logs")).rows[0].n)).toBe(before);
    expect(() => assertAuditSafe({ fine: { name: "ok", amountMinor: 5 } })).not.toThrow();
  });

  it("is append-only: the application role can neither update nor delete, nor can anyone through the trigger", async () => {
    const id = entityId();
    await writeAudit(f.db, { actorId: SYSTEM_USER_ID, action: "x", entityType: "y", entityId: id });
    await expect(f.t.app.query("update audit_logs set action = 'z'")).rejects.toThrow(/permission denied/);
    await expect(f.t.app.query("delete from audit_logs")).rejects.toThrow(/permission denied/);
    await expect(f.t.owner.query("update audit_logs set action = 'z'")).rejects.toThrow(/append-only/);
    await expect(f.t.owner.query("delete from audit_logs")).rejects.toThrow(/append-only/);
  });

  it("belongs to the operation's transaction: a rollback removes it", async () => {
    const id = entityId();
    await expect(
      f.db.transaction().execute(async (tx) => {
        await writeAudit(tx, { actorId: SYSTEM_USER_ID, action: "x", entityType: "y", entityId: id });
        await sql`select 1`.execute(tx);
        throw new Error("operation failed");
      }),
    ).rejects.toThrow("operation failed");
    expect((await f.t.owner.query("select 1 from audit_logs where entity_id = $1", [id])).rowCount).toBe(0);
  });
});
