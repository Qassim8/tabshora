import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAdmin } from "../src/cli/admin";
import { SYSTEM_USER_ID } from "../src/db/systemRoles";
import { call, freshIp, makeUser, signIn, startFixture, type Fixture } from "./support/appFixture";

let f: Fixture;
beforeAll(async () => { f = await startFixture(); });
afterAll(async () => { await f.close(); });

const deps = () => ({ db: f.db, clock: () => f.clock.now, jwtSecret: f.jwtSecret });

describe("auth_events and sessions are protected in the database (03-auth-security §6)", () => {
  it("the application role can add events but never edit or delete them", async () => {
    const u = await makeUser(f);
    await signIn(f, u);
    await expect(f.t.app.query("update auth_events set kind = 'login_ok'")).rejects.toThrow(/permission denied/);
    await expect(f.t.app.query("delete from auth_events")).rejects.toThrow(/permission denied/);
    await expect(f.t.app.query("delete from sessions")).rejects.toThrow(/permission denied/);
    await expect(f.t.app.query("truncate auth_events")).rejects.toThrow(/permission denied/);
  });

  it("even the owner role cannot edit an event (trigger)", async () => {
    const u = await makeUser(f);
    await signIn(f, u);
    await expect(f.t.owner.query("update auth_events set kind = 'logout'")).rejects.toThrow();
  });

  it("only the maintenance role may delete old events and sessions", async () => {
    const u = await makeUser(f);
    await signIn(f, u);
    const c = await f.t.owner.connect();
    try {
      await c.query("set role tabshora_maintenance");
      await expect(c.query("delete from auth_events where at < now() - interval '12 months'")).resolves.toBeTruthy();
      await expect(c.query("delete from sessions where expires_at < now()")).resolves.toBeTruthy();
      await expect(c.query("delete from users")).rejects.toThrow(/permission denied/);
      await expect(c.query("update auth_events set kind = 'logout'")).rejects.toThrow(/permission denied/);
    } finally {
      await c.query("reset role");
      c.release();
    }
  });
});

describe("admin CLI", () => {
  const run = async (argv: string[]) => {
    const out: string[] = [];
    const code = await runAdmin(argv, deps(), (l) => out.push(l));
    return { code, out };
  };

  it("create-owner makes an owner with a temporary password shown once", async () => {
    const email = `owner.${crypto.randomBytes(3).toString("hex")}@school.example`;
    const { code, out } = await run(["create-owner", "--email", email, "--name", "مالك المدرسة"]);
    expect(code).toBe(0);
    const line = out.find((l) => l.includes("المؤقتة"));
    const temp = line?.split(": ")[1] ?? "";
    expect(temp).toMatch(/^[^-]{4}-[^-]{4}-[^-]{4}$/);
    const { rows } = await f.t.owner.query(
      `select u.id, u.must_change_password, u.created_by, r.key, ur.scope_type
         from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where u.email = $1`,
      [email],
    );
    expect(rows).toEqual([expect.objectContaining({ must_change_password: true, created_by: SYSTEM_USER_ID, key: "owner", scope_type: "school" })]);
    const res = await call(f, "POST", "/api/v1/auth/login", { body: { email, password: temp }, ip: freshIp() });
    expect(res.json().mustChangePassword).toBe(true);
    expect((await run(["create-owner", "--email", email, "--name", "مالك المدرسة"])).code).toBe(1);
  });

  it("create-owner refuses bad input without touching the database", async () => {
    const before = (await f.t.owner.query("select count(*)::int n from users")).rows[0].n;
    expect((await run(["create-owner", "--email", "not-an-email", "--name", "x"])).code).toBe(2);
    expect((await run(["create-owner"])).code).toBe(2);
    expect((await f.t.owner.query("select count(*)::int n from users")).rows[0].n).toBe(before);
  });

  it("reset-password gives a new temporary password and records the system as the actor", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const { code, out } = await run(["reset-password", u.email]);
    expect(code).toBe(0);
    const temp = out[0]?.split(": ")[1] ?? "";
    expect((await call(f, "GET", "/api/v1/me", { jar })).statusCode).toBe(401);
    expect((await call(f, "POST", "/api/v1/auth/login", { body: { email: u.email, password: temp }, ip: freshIp() })).json().mustChangePassword).toBe(true);
    const ev = await f.t.owner.query("select actor_id from auth_events where user_id = $1 and kind = 'password_reset_by_owner'", [u.id]);
    expect(ev.rows[0].actor_id).toBe(SYSTEM_USER_ID);
    expect((await run(["reset-password", "nobody@school.example"])).code).toBe(1);
    expect((await run(["reset-password", "system@tabshora.invalid"])).code).toBe(1);
  });
});
