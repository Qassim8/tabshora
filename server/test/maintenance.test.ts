import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/db";
import { runMaintenance } from "../src/cli/maintenance";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import { makeUser, startFixture, type Fixture, type TestUser } from "./support/appFixture";

let f: Fixture;
let u: TestUser;
const NOW = new Date("2027-06-15T03:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

beforeAll(async () => {
  f = await startFixture();
  u = await makeUser(f);
});
afterAll(async () => { await f.close(); });

const event = (kind: string, at: Date) =>
  f.t.owner.query("insert into auth_events (user_id, kind, at) values ($1,$2,$3) returning id", [u.id, kind, at]);
const session = (expires: Date) =>
  f.t.owner.query(
    `insert into sessions (user_id, family_id, family_started_at, refresh_token_hash, expires_at, created_at)
     values ($1, gen_random_uuid(), $2, $3, $4, $2) returning id`,
    [u.id, ago(400), crypto.randomBytes(32), expires],
  );
const key = (expires: Date) =>
  f.t.owner.query(
    "insert into idempotency_keys (key, user_id, route, request_hash, status, expires_at) values (gen_random_uuid(), $1, 'POST /x', $2, 'done', $3)",
    [u.id, crypto.randomBytes(32), expires],
  );
const count = async (table: string) =>
  Number((await f.t.owner.query(`select count(*) n from ${table}`)).rows[0].n);

describe("maintenance (DEC-041)", () => {
  it("deletes what is past retention and nothing else, and says only how many", async () => {
    await event("login_ok", ago(400)); // 13 months: goes
    await event("login_ok", ago(366)); // goes
    await event("login_ok", ago(200)); // stays
    await event("login_failed", ago(1)); // stays
    await session(ago(8)); // ended 8 days ago: goes
    await session(ago(1)); // ended yesterday: stays (reuse detection, investigation)
    await session(new Date(NOW.getTime() + 86_400_000)); // live: stays
    await key(ago(1)); // expired: goes
    await key(new Date(NOW.getTime() + 3600_000)); // live: stays

    const usersBefore = await count("users");
    const auditBefore = await count("audit_logs");
    const r = await runMaintenance(createDb(f.t.maintenance), NOW);

    expect(r).toEqual({ authEvents: 2, sessions: 1, idempotencyKeys: 1 });
    expect(await count("auth_events")).toBe(2);
    expect(await count("sessions")).toBe(2);
    expect(await count("idempotency_keys")).toBe(1);
    expect(await count("users")).toBe(usersBefore);
    expect(await count("audit_logs")).toBe(auditBefore);
  });

  it("is repeatable: a second run deletes nothing more", async () => {
    expect(await runMaintenance(createDb(f.t.maintenance), NOW)).toEqual({
      authEvents: 0,
      sessions: 0,
      idempotencyKeys: 0,
    });
  });

  it("a rotated old row and its live successor: the old one goes without breaking the chain", async () => {
    const old = await session(ago(20));
    const next = await session(new Date(NOW.getTime() + 5 * 86_400_000));
    await f.t.owner.query("update sessions set replaced_by = $1 where id = $2", [next.rows[0].id, old.rows[0].id]);
    const r = await runMaintenance(createDb(f.t.maintenance), NOW);
    expect(r.sessions).toBe(1);
    expect((await f.t.owner.query("select 1 from sessions where id = $1", [next.rows[0].id])).rowCount).toBe(1);
  });

  it("only the maintenance role can do it: the application role cannot delete these tables", async () => {
    await expect(f.t.app.query("delete from auth_events")).rejects.toThrow(/permission denied/);
    await expect(f.t.app.query("delete from sessions")).rejects.toThrow(/permission denied/);
  });

  it("the maintenance role can do nothing else", async () => {
    const m = f.t.maintenance;
    await expect(m.query("delete from users where id <> $1", [SYSTEM_USER_ID])).rejects.toThrow(/permission denied/);
    await expect(m.query("delete from audit_logs")).rejects.toThrow(/permission denied/);
    await expect(m.query("update users set full_name = 'x'")).rejects.toThrow(/permission denied/);
    await expect(m.query("insert into auth_events (kind) values ('login_ok')")).rejects.toThrow(/permission denied/);
    await expect(m.query("select 1 from users")).rejects.toThrow(/permission denied/);
  });
});
