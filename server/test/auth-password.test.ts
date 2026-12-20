import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetPassword } from "../src/auth/service";
import { absorb, call, freshIp, makeUser, randomPassword, signIn, startFixture, type Fixture, type Jar } from "./support/appFixture";

let f: Fixture;
beforeAll(async () => {
  f = await startFixture();
  // A route that is neither public nor open to a temporary password.
  f.app.get("/api/v1/_probe", async () => ({ ok: true }));
});
afterAll(async () => { await f.close(); });

const probe = (jar: Jar) => call(f, "GET", "/api/v1/_probe", { jar });
const change = (jar: Jar, currentPassword: string, newPassword: string) =>
  call(f, "POST", "/api/v1/auth/change-password", { jar, body: { currentPassword, newPassword } });
const deps = () => ({ db: f.db, clock: () => f.clock.now, jwtSecret: f.jwtSecret });

describe("a temporary password (03-auth-security §3)", () => {
  it("opens nothing but /me, logout and change-password until it is changed", async () => {
    const u = await makeUser(f, { mustChange: true });
    const { jar, res } = await signIn(f, u);
    expect(res.json().mustChangePassword).toBe(true);
    const blocked = await probe(jar);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("password_change_required");
    const me = await call(f, "GET", "/api/v1/me", { jar });
    expect(me.statusCode).toBe(200);
    expect(me.json().mustChangePassword).toBe(true);

    const done = await change(jar, u.password, "a perfectly fine new passphrase");
    expect(done.statusCode).toBe(204);
    absorb(jar, done);
    expect((await probe(jar)).statusCode).toBe(200);
    expect((await call(f, "GET", "/api/v1/me", { jar })).json().mustChangePassword).toBe(false);
  });

  it("an ordinary session reaches the same route", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    expect((await probe(jar)).statusCode).toBe(200);
  });

  it("the restriction follows the account, not the old token: a reset locks an open session down", async () => {
    const u = await makeUser(f);
    const owner = await makeUser(f);
    const { jar } = await signIn(f, u);
    await resetPassword(deps(), u.id, owner.id, { ip: null, userAgent: null });
    expect((await probe(jar)).statusCode).toBe(401); // all its sessions ended
  });

  it("logout is allowed while restricted", async () => {
    const u = await makeUser(f, { mustChange: true });
    const { jar } = await signIn(f, u);
    expect((await call(f, "POST", "/api/v1/auth/logout", { jar })).statusCode).toBe(204);
  });
});

describe("changing the password", () => {
  it("ends every other session, issues a fresh one, and the old password stops working", async () => {
    const u = await makeUser(f);
    const a = await signIn(f, u);
    const b = await signIn(f, u);
    const newPassword = "a perfectly fine new passphrase";
    const res = await change(a.jar, u.password, newPassword);
    expect(res.statusCode).toBe(204);
    const stale = { ...a.jar };
    absorb(a.jar, res);
    expect((await call(f, "GET", "/api/v1/me", { jar: a.jar })).statusCode).toBe(200);
    expect((await call(f, "GET", "/api/v1/me", { jar: stale })).statusCode).toBe(401);
    expect((await call(f, "GET", "/api/v1/me", { jar: b.jar })).statusCode).toBe(401);
    expect((await call(f, "POST", "/api/v1/auth/refresh", { jar: b.jar, ip: b.ip })).statusCode).toBe(401);
    expect((await signIn(f, u, freshIp(), u.password)).res.statusCode).toBe(401);
    expect((await signIn(f, u, freshIp(), newPassword)).res.statusCode).toBe(200);
    const ev = await f.t.owner.query("select kind, actor_id from auth_events where user_id = $1 and kind = 'password_changed'", [u.id]);
    expect(ev.rowCount).toBe(1);
    expect(ev.rows[0].actor_id).toBe(u.id);
  });

  it("asks for the current password, and wrong guesses count towards the lock", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    for (let i = 0; i < 4; i++) {
      const r = await change(jar, randomPassword(), "a perfectly fine new passphrase");
      expect(r.statusCode).toBe(422);
    }
    const fifth = await change(jar, randomPassword(), "a perfectly fine new passphrase");
    expect(fifth.statusCode).toBe(401);
    expect(fifth.json().error.message).toMatch(/مقفل/);
    const { rows } = await f.t.owner.query("select locked_until from users where id = $1", [u.id]);
    expect(rows[0].locked_until).not.toBeNull();
  });

  it("refuses a short, common, own-email or unchanged new password, saying why", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const cases: [string, RegExp][] = [
      ["short", /10/],
      ["password123", /شائعة/],
      ["Qwertyuiop", /شائعة/],
      [u.email, /بريدك/],
      [u.password, /مختلفة/],
    ];
    for (const [candidate, message] of cases) {
      const r = await change(jar, u.password, candidate);
      expect(r.statusCode, candidate).toBe(422);
      const e = r.json().error;
      expect(JSON.stringify([e.message, e.details]), candidate).toMatch(message);
    }
    // The session and the old password are untouched by the refusals.
    expect((await call(f, "GET", "/api/v1/me", { jar })).statusCode).toBe(200);
  });

  it("never echoes either password back", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const wrong = randomPassword();
    const r = await change(jar, wrong, "short");
    expect(r.body).not.toContain(wrong);
    expect(r.body).not.toContain("short\"");
  });
});

describe("password reset by the owner or the CLI", () => {
  it("returns a temporary password once, restricts the account, ends its sessions, records who", async () => {
    const u = await makeUser(f);
    const owner = await makeUser(f);
    const { jar } = await signIn(f, u);
    const temp = await resetPassword(deps(), u.id, owner.id, { ip: null, userAgent: null });
    expect(temp).toMatch(/^[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}$/);
    expect((await call(f, "GET", "/api/v1/me", { jar })).statusCode).toBe(401);
    const again = await signIn(f, u, freshIp(), temp);
    expect(again.res.json().mustChangePassword).toBe(true);
    const ev = await f.t.owner.query("select actor_id from auth_events where user_id = $1 and kind = 'password_reset_by_owner'", [u.id]);
    expect(ev.rows[0].actor_id).toBe(owner.id);
    const stored = await f.t.owner.query("select password_hash from users where id = $1", [u.id]);
    expect(stored.rows[0].password_hash).not.toContain(temp);
  });

  it("clears a lock, so the person can come back with the new password", async () => {
    const u = await makeUser(f);
    const owner = await makeUser(f);
    for (let i = 0; i < 5; i++) await signIn(f, u, freshIp(), randomPassword());
    const temp = await resetPassword(deps(), u.id, owner.id, { ip: null, userAgent: null });
    expect((await signIn(f, u, freshIp(), temp)).res.statusCode).toBe(200);
  });

  it("an unknown user is not found", async () => {
    await expect(
      resetPassword(deps(), "11111111-1111-4111-8111-111111111111", (await makeUser(f)).id, { ip: null, userAgent: null }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
