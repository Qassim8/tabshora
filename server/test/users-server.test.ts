/**
 * What only the server can show for user accounts (B4-2): two requests at
 * once, sessions that must end, a failure in the middle, and where a temporary
 * password must never be found. The rules both sides share are in
 * src/services/mock/users.parity.test.ts.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { AppError } from "@/shared/errors";
import type { Id, UserInput } from "@/shared/schemas";
import { PASSWORD_SHOWN_ONCE_MESSAGE } from "@/shared/userRules";
import { parityTargets } from "@/test/parity";
import type { Parity } from "@/test/parityTypes";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import { absorb, call, freshIp, type Fixture, type Jar } from "./support/appFixture";

const make = parityTargets[0]![1];
type ServerParity = Parity & { rawPool: pg.Pool; fixture: Fixture };

describe("user accounts on the server", () => {
  let h: ServerParity;
  beforeEach(async () => {
    h = (await make()) as ServerParity;
    await h.as("owner");
  });
  afterEach(() => h.close());

  const users = () => h.services.users;
  const key = () => crypto.randomUUID();
  const input = (over: Partial<UserInput> = {}): UserInput => ({
    fullName: "ليلى المحاسبة",
    email: "layla@tabshora.example",
    phone: null,
    roleKey: "accountant",
    allBranches: true,
    branchIds: [],
    ...over,
  });
  const rows = async <T = Record<string, unknown>>(sql: string, values: unknown[] = []) =>
    (await h.rawPool.query(sql, values)).rows as T[];
  const count = async (sql: string, values: unknown[] = []) =>
    Number((await rows<{ n: string }>(`select count(*) as n from ${sql}`, values))[0]?.n);
  const live = (id: Id) => count("sessions where user_id = $1 and revoked_at is null", [id]);
  const codeOf = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof AppError ? e.code : String(e)),
    );

  /** Until this many requests wait on a lock in this database. */
  const blocked = async (n: number) => {
    for (let i = 0; i < 400; i++) {
      if ((await count("pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")) >= n) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error("the requests never waited on a lock");
  };
  /** Runs `hold` in an open transaction, starts the requests, lets `then` run once they wait, and commits. */
  const while_ = async <T>(
    hold: (c: pg.PoolClient) => Promise<unknown>,
    start: () => Promise<T>[],
    then?: (c: pg.PoolClient) => Promise<unknown>,
  ): Promise<T[]> => {
    const c = await h.rawPool.connect();
    try {
      await c.query("begin");
      await hold(c);
      const going = start();
      const all = Promise.all(going);
      all.catch(() => undefined);
      await blocked(going.length);
      await then?.(c);
      await c.query("commit");
      return await all;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  };
  const holdUsers = (c: pg.PoolClient) => c.query("select pg_advisory_xact_lock(hashtext('tabshora:users'))");

  const login = (email: string, password: string) =>
    call(h.fixture, "POST", "/api/v1/auth/login", { body: { email, password }, ip: freshIp() });

  describe("two at once", () => {
    it("the same email twice makes one account and one refusal", async () => {
      const out = await while_(holdUsers, () => [
        codeOf(users().create(input(), key())),
        codeOf(users().create(input({ email: "Layla@Tabshora.example" }), key())),
      ]);
      expect(out.sort()).toEqual(["conflict", "ok"]);
      expect(await count("users where email = 'layla@tabshora.example'")).toBe(1);
      expect(await count("audit_logs where action = 'user.create'")).toBe(1);
    });

    it("the same request twice makes one account and shows one password", async () => {
      const k = key();
      const out = await Promise.allSettled([users().create(input(), k), users().create(input(), k)]);
      expect(out.map((o) => o.status).sort()).toEqual(["fulfilled", "rejected"]);
      const refused = out.find((o) => o.status === "rejected");
      expect((refused?.reason as AppError).message).toBe(PASSWORD_SHOWN_ONCE_MESSAGE);
      expect(await count("users where email = 'layla@tabshora.example'")).toBe(1);
    });

    /** Two owners, each with a session; `act(other)` is what each does to the other at the same time. */
    const bothOwners = async (act: (id: Id, email: string) => Promise<unknown>) => {
      const { user, temporaryPassword } = await users().create(input({ email: "o2@tabshora.example", roleKey: "owner" }), key());
      await h.signIn(user.email, temporaryPassword);
      await h.services.session.changePassword({ currentPassword: temporaryPassword, newPassword: "a brand new passphrase" });
      const c = await h.rawPool.connect();
      try {
        await c.query("begin");
        await holdUsers(c);
        const second = codeOf(act(h.seed.users.owner, "owner@tabshora.example"));
        await blocked(1);
        await h.as("owner");
        const first = codeOf(act(user.id, user.email));
        await blocked(2);
        await c.query("commit");
        return [await first, await second].sort();
      } finally {
        c.release();
      }
    };
    const ACTIVE_OWNERS =
      "users u where u.is_active and exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = 'owner')";

    it("two owners disabling each other leave one owner", async () => {
      expect(await bothOwners((id) => users().setActive(id, false, key()))).toEqual(["forbidden", "ok"]);
      expect(await count(ACTIVE_OWNERS)).toBe(1);
    });

    it("two owners taking the role off each other leave one owner", async () => {
      expect(await bothOwners((id, email) => users().update(id, input({ email }), key()))).toEqual(["forbidden", "ok"]);
      expect(await count(ACTIVE_OWNERS)).toBe(1);
    });
  });

  describe("sessions", () => {
    const accountant = () => h.seed.users.accountant;

    it("disabling ends them at once, and enabling again does not bring them back", async () => {
      await h.as("accountant");
      await h.services.session.me();
      await h.as("owner");
      await users().setActive(accountant(), false, key());
      expect(await live(accountant())).toBe(0);
      await users().setActive(accountant(), true, key());
      expect(await live(accountant())).toBe(0);
      await h.as("accountant"); // still holds the old cookies
      expect(await codeOf(h.services.session.me())).toBe("unauthenticated");
    });

    it("a new password ends them, and the old password no longer opens the account", async () => {
      const { user, temporaryPassword } = await users().create(input(), key());
      await h.signIn(user.email, temporaryPassword);
      expect(await live(user.id)).toBe(1);
      await h.as("owner");
      const reset = await users().resetPassword(user.id, key());
      expect(await live(user.id)).toBe(0);
      expect((await login(user.email, temporaryPassword)).statusCode).toBe(401);
      expect((await login(user.email, reset.temporaryPassword)).json()).toEqual({ userId: user.id, mustChangePassword: true });
      expect(await rows("select kind, actor_id from auth_events where user_id = $1 and kind = 'password_reset_by_owner'", [user.id])).toEqual([
        { kind: "password_reset_by_owner", actor_id: h.seed.users.owner },
      ]);
    });

    it("changing the role or enabling ends none", async () => {
      await h.as("accountant");
      await h.as("owner");
      const row = (await users().list()).items.find((i) => i.user.id === accountant())!;
      await users().update(accountant(), input({ email: row.user.email, roleKey: "general_manager" }), key());
      expect(await live(accountant())).toBe(1);
      await h.as("accountant"); // the session they already had
      expect((await h.services.session.me()).roles.map((r) => r.key)).toEqual(["general_manager"]);
    });

    it("a right taken away is gone on the next request", async () => {
      const { user, temporaryPassword } = await users().create(input({ email: "o2@tabshora.example", roleKey: "owner" }), key());
      await h.signIn(user.email, temporaryPassword);
      await h.services.session.changePassword({ currentPassword: temporaryPassword, newPassword: "a brand new passphrase" });
      expect(await codeOf(users().list())).toBe("ok"); // now cached
      await h.as("owner");
      await users().update(user.id, input({ email: user.email }), key());
      await h.signIn(user.email, "a brand new passphrase");
      expect(await codeOf(users().list())).toBe("forbidden");
    });

    /** Whoever disables the account, half way: the row is written, not yet committed. */
    const disabling = (id: Id) => (c: pg.PoolClient) => c.query("update users set is_active = false where id = $1", [id]);
    const revoking = (id: Id) => (c: pg.PoolClient) =>
      c.query("update sessions set revoked_at = now(), revoke_reason = 'disabled' where user_id = $1", [id]);

    it("a sign-in that began before the account was disabled gets no session", async () => {
      const { user, temporaryPassword } = await users().create(input(), key());
      const [res] = await while_(disabling(user.id), () => [login(user.email, temporaryPassword)], revoking(user.id));
      expect(res?.statusCode).toBe(401);
      expect(await live(user.id)).toBe(0);
    });

    it("a sign-in with the old password that began before the reset gets no session", async () => {
      const { user, temporaryPassword } = await users().create(input(), key());
      const [res] = await while_(
        (c) => c.query("update users set password_hash = 'x', password_changed_at = now() + interval '1 day' where id = $1", [user.id]),
        () => [login(user.email, temporaryPassword)],
      );
      expect(res?.statusCode).toBe(401);
      expect(await live(user.id)).toBe(0);
    });

    it("a refresh that began before the account was disabled gets no session", async () => {
      const { user, temporaryPassword } = await users().create(input(), key());
      const jar: Jar = absorb({}, await login(user.email, temporaryPassword));
      const [res] = await while_(
        disabling(user.id),
        () => [Promise.resolve(call(h.fixture, "POST", "/api/v1/auth/refresh", { jar }))],
        revoking(user.id),
      );
      expect(res?.statusCode).toBe(401);
      expect(await live(user.id)).toBe(0);
    });

    it("a session made while the disabling waits is ended too", async () => {
      const { user } = await users().create(input(), key());
      const signingIn = async (c: pg.PoolClient) => {
        await c.query("select 1 from users where id = $1 for no key update", [user.id]);
        await c.query(
          "insert into sessions (user_id, family_id, family_started_at, refresh_token_hash, expires_at) values ($1, gen_random_uuid(), now(), 'x', now() + interval '1 day')",
          [user.id],
        );
      };
      expect(await while_(signingIn, () => [codeOf(users().setActive(user.id, false, key()))])).toEqual(["ok"]);
      expect(await count("sessions where user_id = $1", [user.id])).toBe(1);
      expect(await live(user.id)).toBe(0);
    });
  });

  it("the author who was disabled while the request waited changes nothing", async () => {
    const out = await while_(
      async (c) => {
        await holdUsers(c);
        await c.query("update users set is_active = false where id = $1", [h.seed.users.owner]);
      },
      () => [codeOf(users().create(input(), key()))],
    );
    expect(out).toEqual(["forbidden"]);
    expect(await count("users where email = 'layla@tabshora.example'")).toBe(0);
  });

  it("the author whose role was taken while the request waited changes nothing", async () => {
    const out = await while_(
      async (c) => {
        await holdUsers(c);
        await c.query("update user_roles set role_id = (select id from roles where key = 'accountant') where user_id = $1", [
          h.seed.users.owner,
        ]);
      },
      () => [codeOf(users().create(input(), key()))],
    );
    expect(out).toEqual(["forbidden"]);
    expect(await count("users where email = 'layla@tabshora.example'")).toBe(0);
  });

  it("a temporary password is nowhere in the database or the log, in clear", async () => {
    const { user, temporaryPassword } = await users().create(input(), key());
    const reset = await users().resetPassword(user.id, key());
    await login(user.email, reset.temporaryPassword);
    const tables = await rows<{ t: string }>("select tablename as t from pg_tables where schemaname = 'public'");
    expect(tables.map((t) => t.t)).toEqual(expect.arrayContaining(["audit_logs", "idempotency_keys", "auth_events", "users"]));
    for (const secret of [temporaryPassword, reset.temporaryPassword])
      for (const written of [secret, secret.replaceAll("-", "")]) {
        for (const { t } of tables)
          expect(await count(`"${t}" x where position($1 in x::text) > 0`, [written]), t).toBe(0);
        expect(h.fixture.logs.join("")).not.toContain(written);
      }
    // Kept with the key: who was made, and that nothing else was.
    const kept = await rows<{ route: string; response_body: object }>(
      "select route, response_body from idempotency_keys where route like '%/users%' order by created_at, route",
    );
    expect(kept.map((k) => [k.route, Object.keys(k.response_body)])).toEqual([
      ["POST /users", ["user"]],
      ["POST /users/:id/reset-password", []],
    ]);
  });

  describe("each write", () => {
    /** Every change, on the accountant or a new user; the lock and the state it needs are set first. */
    const writes: [name: string, action: string, setup: string | null, run: (id: Id, k: string) => Promise<unknown>][] = [
      ["create", "user.create", null, (_id, k) => users().create(input(), k)],
      ["update", "user.update", null, (id, k) => users().update(id, input(), k)],
      ["disable", "user.disable", null, (id, k) => users().setActive(id, false, k)],
      ["enable", "user.enable", "update users set is_active = false where id = $1", (id, k) => users().setActive(id, true, k)],
      ["reset", "user.reset_password", null, (id, k) => users().resetPassword(id, k)],
      ["unlock", "user.unlock", "update users set locked_until = '2100-01-01' where id = $1", (id, k) => users().unlock(id, k)],
    ];
    const state = async () =>
      (
        await rows(
          `select (select jsonb_agg(to_jsonb(u) - 'updated_at' order by u.id) from users u) as users,
                  (select jsonb_agg(to_jsonb(r) order by r.id) from user_roles r) as roles,
                  (select count(*) from sessions where revoked_at is null) as live,
                  (select count(*) from audit_logs) as audits, (select count(*) from auth_events) as events,
                  (select count(*) from idempotency_keys) as keys`,
        )
      )[0];

    it.each(writes)("%s: one audit row and one kept key, or nothing at all", async (_name, action, setup, run) => {
      const id = h.seed.users.accountant;
      await h.as("accountant");
      await h.as("owner");
      if (setup) await rows(setup, [id]);
      const before = await state();
      const k = key();

      // The last thing written fails: the audit row is refused by the database.
      await rows(
        `create function no_audit() returns trigger language plpgsql as $f$ begin raise exception 'no audit'; end $f$`,
      );
      await rows("create trigger no_audit before insert on audit_logs for each row execute function no_audit()");
      expect(await codeOf(run(id, k))).toBe("network");
      expect(await state()).toEqual(before);
      await rows("drop trigger no_audit on audit_logs");

      expect(await codeOf(run(id, k))).toBe("ok");
      const logs = await rows("select actor_id, entity_type, request_id is not null as traced from audit_logs where action = $1", [action]);
      expect(logs).toEqual([{ actor_id: h.seed.users.owner, entity_type: "user", traced: true }]);
      expect(await rows("select status, user_id from idempotency_keys where key = $1", [k])).toEqual([
        { status: "done", user_id: h.seed.users.owner },
      ]);
    });

    it("asks for the key, a session and the page's own token", async () => {
      const url = `/api/v1/users/${h.seed.users.accountant}/unlock`;
      expect((await call(h.fixture, "GET", "/api/v1/users")).statusCode).toBe(401);
      const { user, temporaryPassword } = await users().create(input({ email: "o2@tabshora.example", roleKey: "owner" }), key());
      const jar = absorb({}, await login(user.email, temporaryPassword));
      expect((await call(h.fixture, "POST", url, { jar })).json().error.code).toBe("password_change_required");
      absorb(
        jar,
        await call(h.fixture, "POST", "/api/v1/auth/change-password", {
          jar,
          body: { currentPassword: temporaryPassword, newPassword: "a brand new passphrase" },
        }),
      );
      const noKey = await call(h.fixture, "POST", url, { jar });
      expect([noKey.statusCode, noKey.json().error.code]).toEqual([422, "validation"]);
      const headers = { "idempotency-key": key() };
      expect((await call(h.fixture, "POST", url, { jar, headers, csrf: null })).statusCode).toBe(403);
      expect((await call(h.fixture, "POST", url, { jar, headers })).statusCode).toBe(204);
    });
  });

  it("the system account is not listed and cannot be touched", async () => {
    expect((await users().list()).items.some((i) => i.user.id === SYSTEM_USER_ID)).toBe(false);
    for (const change of [
      () => users().setActive(SYSTEM_USER_ID, true, key()),
      () => users().resetPassword(SYSTEM_USER_ID, key()),
      () => users().unlock(SYSTEM_USER_ID, key()),
      () => users().update(SYSTEM_USER_ID, input(), key()),
    ])
      expect(await codeOf(change())).toBe("not_found");
    expect(await rows("select is_active, password_hash from users where id = $1", [SYSTEM_USER_ID])).toEqual([
      { is_active: false, password_hash: null },
    ]);
  });

  it("wrong passwords lock the account, the list shows it, and the owner opens it", async () => {
    const { user, temporaryPassword } = await users().create(input(), key());
    for (let i = 0; i < 5; i++) await login(user.email, "not the password");
    expect((await login(user.email, temporaryPassword)).statusCode).toBe(401);
    const row = async () => (await users().list()).items.find((i) => i.user.id === user.id)!;
    const locked = await row();
    expect(Date.parse(locked.lockedUntil ?? "") - h.fixture.clock.now.getTime()).toBe(15 * 60_000);
    expect(locked.failedLogins).toBe(6);
    await users().unlock(user.id, key());
    expect((await row()).lockedUntil).toBeNull();
    expect((await login(user.email, temporaryPassword)).statusCode).toBe(200);
    expect(await rows("select actor_id from auth_events where kind = 'unlock' and user_id = $1", [user.id])).toEqual([
      { actor_id: h.seed.users.owner },
    ]);
    // Only the last 24 hours are counted.
    h.fixture.clock.now = new Date(h.fixture.clock.now.getTime() + 25 * 3600_000);
    expect((await row()).failedLogins).toBe(0);
  });
});
