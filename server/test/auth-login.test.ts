import crypto from "node:crypto";
import { hash } from "@node-rs/argon2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BAD_CREDENTIALS_MESSAGE } from "../src/auth/config";
import { DISABLED_ACCOUNT_MESSAGE } from "@/shared/login";
import { call, freshIp, makeUser, randomPassword, signIn, startFixture, type Fixture } from "./support/appFixture";

let f: Fixture;
beforeAll(async () => { f = await startFixture(); });
afterAll(async () => { await f.close(); });

const login = (email: string, password: string, ip = freshIp()) =>
  call(f, "POST", "/api/v1/auth/login", { body: { email, password }, ip });

const events = (userId: string) =>
  f.t.owner.query("select kind, ip::text, user_agent, email_hash, actor_id from auth_events where user_id = $1 order by at, id", [userId]);

describe("sign-in", () => {
  it("answers with the user and whether the password is temporary", async () => {
    const u = await makeUser(f);
    const res = await login(u.email.toUpperCase(), u.password);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ userId: u.id, mustChangePassword: false });
    const temp = await makeUser(f, { mustChange: true });
    expect((await login(temp.email, temp.password)).json().mustChangePassword).toBe(true);
  });

  it("records login_ok with the client, stamps last login and zeroes the failure count", async () => {
    const u = await makeUser(f);
    await login(u.email, "wrong-wrong-wrong");
    const ip = freshIp();
    await login(u.email, u.password, ip);
    const row = (await f.t.owner.query("select last_login_at, failed_login_count from users where id = $1", [u.id])).rows[0];
    expect(row.failed_login_count).toBe(0);
    expect(new Date(row.last_login_at).toISOString()).toBe(f.clock.now.toISOString());
    const ev = (await events(u.id)).rows;
    expect(ev.map((e) => e.kind).sort()).toEqual(["login_failed", "login_ok"]);
    const ok = ev.find((e) => e.kind === "login_ok");
    expect(ok?.ip).toBe(`${ip}/32`);
    expect(ok?.user_agent).toBe("vitest-browser");
  });

  it("stores an argon2id hash with the documented parameters, never the password", async () => {
    const u = await makeUser(f);
    const { rows } = await f.t.owner.query("select password_hash from users where id = $1", [u.id]);
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(rows[0].password_hash).not.toContain(u.password);
  });

  it("rehashes at sign-in when the stored hash used other parameters", async () => {
    const u = await makeUser(f);
    const weak = await hash(u.password, { memoryCost: 8192, timeCost: 1, parallelism: 1 });
    await f.t.owner.query("update users set password_hash = $2 where id = $1", [u.id, weak]);
    expect((await login(u.email, u.password)).statusCode).toBe(200);
    const { rows } = await f.t.owner.query("select password_hash h from users where id = $1", [u.id]);
    expect(rows[0].h).toMatch(/\$m=19456,t=2,p=1\$/);
  });
});

describe("no disclosure of whether an email exists (03-auth-security §4)", () => {
  it("unknown email and wrong password give the same status, code and message", async () => {
    const u = await makeUser(f);
    const wrong = await login(u.email, randomPassword());
    const unknown = await login(`nobody.${crypto.randomBytes(3).toString("hex")}@school.example`, randomPassword());
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    const strip = (r: typeof wrong) => {
      const e = r.json().error;
      return { code: e.code, message: e.message, details: e.details };
    };
    expect(strip(unknown)).toEqual(strip(wrong));
    expect(unknown.json().error.message).toBe(BAD_CREDENTIALS_MESSAGE);
  });

  it("an unknown email costs about as much work as a wrong password (dummy hash)", async () => {
    const u = await makeUser(f);
    const time = async (email: string) => {
      const t0 = performance.now();
      await login(email, randomPassword());
      return performance.now() - t0;
    };
    await time(u.email); // warm up the native module and the dummy hash
    await time("warmup@school.example");
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
    const known: number[] = [];
    const unknown: number[] = [];
    for (let i = 0; i < 7; i++) {
      known.push(await time(u.email));
      unknown.push(await time(`ghost${i}@school.example`));
    }
    expect(med(unknown)).toBeGreaterThan(med(known) * 0.5);
  });

  it("the failed attempt of an unknown email is audited by hash, never by the address", async () => {
    const email = `ghost.${crypto.randomBytes(4).toString("hex")}@school.example`;
    await login(email, randomPassword());
    const hashed = crypto.createHash("sha256").update(email).digest();
    const { rows } = await f.t.owner.query("select kind, user_id, email_hash from auth_events where email_hash = $1", [hashed]);
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("login_failed");
    expect(rows[0].user_id).toBeNull();
    const dump = JSON.stringify((await f.t.owner.query("select * from auth_events")).rows);
    expect(dump).not.toContain(email);
  });

  it("a disabled account says so only to someone who knows the password", async () => {
    const u = await makeUser(f, { active: false });
    expect((await login(u.email, randomPassword())).json().error.message).toBe(BAD_CREDENTIALS_MESSAGE);
    const right = await login(u.email, u.password);
    expect(right.statusCode).toBe(401);
    expect(right.json().error.message).toBe(DISABLED_ACCOUNT_MESSAGE);
  });
});

describe("account lock (03-auth-security §4)", () => {
  it("locks at the fifth failure, refuses even the right password, and opens after 15 minutes", async () => {
    const u = await makeUser(f);
    for (let i = 0; i < 4; i++) expect((await login(u.email, randomPassword())).json().error.message).toBe(BAD_CREDENTIALS_MESSAGE);
    const fifth = await login(u.email, randomPassword());
    expect(fifth.statusCode).toBe(401);
    expect(fifth.json().error.message).toMatch(/15 دقيقة/);
    const locked = await login(u.email, u.password);
    expect(locked.statusCode).toBe(401);
    expect(locked.json().error.message).toMatch(/مقفل/);
    expect((await events(u.id)).rows.map((e) => e.kind)).toContain("locked");

    f.clock.now = new Date(f.clock.now.getTime() + 14 * 60_000);
    expect((await login(u.email, u.password)).statusCode).toBe(401);
    f.clock.now = new Date(f.clock.now.getTime() + 2 * 60_000);
    expect((await login(u.email, u.password)).statusCode).toBe(200);
  });

  it("a second lock the same day lasts twice as long", async () => {
    const u = await makeUser(f);
    const lockOnce = async () => {
      let last;
      for (let i = 0; i < 5; i++) last = await login(u.email, randomPassword());
      return last?.json().error.message as string;
    };
    expect(await lockOnce()).toMatch(/15 دقيقة/);
    f.clock.now = new Date(f.clock.now.getTime() + 16 * 60_000);
    expect(await lockOnce()).toMatch(/30 دقيقة/);
    f.clock.now = new Date(f.clock.now.getTime() + 31 * 60_000);
    expect(await lockOnce()).toMatch(/60 دقيقة/);
  });

  it("a success resets the count, so scattered failures never lock", async () => {
    const u = await makeUser(f);
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 4; i++) await login(u.email, randomPassword());
      expect((await login(u.email, u.password)).statusCode).toBe(200);
    }
  });

  it("the owner can open a lock; it is audited with who did it", async () => {
    const { unlockIn } = await import("../src/auth/service");
    const u = await makeUser(f);
    const owner = await makeUser(f);
    for (let i = 0; i < 5; i++) await login(u.email, randomPassword());
    expect((await login(u.email, u.password)).statusCode).toBe(401);
    await f.db.transaction().execute((tx) =>
      unlockIn(tx, { userId: u.id, actorId: owner.id, now: f.clock.now, meta: { ip: null, userAgent: null } }),
    );
    expect((await login(u.email, u.password)).statusCode).toBe(200);
    const unlock = (await events(u.id)).rows.find((e) => e.kind === "unlock");
    expect(unlock?.actor_id).toBe(owner.id);
  });
});

describe("limit per IP (03-auth-security §4)", () => {
  it("allows 10 attempts a minute, then answers 429 rate_limited with Retry-After", async () => {
    const ip = freshIp();
    const u = await makeUser(f);
    for (let i = 0; i < 10; i++) expect((await login(`x${i}@school.example`, randomPassword(), ip)).statusCode).toBe(401);
    const eleventh = await login(u.email, u.password, ip);
    expect(eleventh.statusCode).toBe(429);
    expect(eleventh.json().error.code).toBe("rate_limited");
    expect(Number(eleventh.headers["retry-after"])).toBeGreaterThan(0);
    // Another address is not affected, and the block ends with the minute.
    expect((await login(u.email, u.password, freshIp())).statusCode).toBe(200);
    f.clock.now = new Date(f.clock.now.getTime() + 61_000);
    expect((await login(u.email, u.password, ip)).statusCode).toBe(200);
  });

  it("allows 100 an hour: slow guessing from one address is stopped too", async () => {
    const ip = freshIp();
    let blocked = 0;
    for (let i = 0; i < 105; i++) {
      f.clock.now = new Date(f.clock.now.getTime() + 7_000);
      const r = await login(`slow${i}@school.example`, randomPassword(), ip);
      if (r.statusCode === 429) blocked += 1;
    }
    expect(blocked).toBe(5);
  });

  it("counts a locked-out or successful attempt as well", async () => {
    const ip = freshIp();
    const u = await makeUser(f);
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await login(u.email, u.password, ip)).statusCode);
    expect(codes.at(-1)).toBe(429);
  });
});

describe("the session after sign-in", () => {
  it("opens /me and carries the role's grants", async () => {
    const u = await makeUser(f, { role: "owner" });
    const { jar } = await signIn(f, u);
    const me = await call(f, "GET", "/api/v1/me", { jar });
    expect(me.statusCode).toBe(200);
    const body = me.json();
    expect(body.user.id).toBe(u.id);
    expect(body.mustChangePassword).toBe(false);
    expect(body.roles.map((r: { key: string }) => r.key)).toEqual(["owner"]);
    expect(body.grants.length).toBeGreaterThan(50);
    expect(body.grants.every((g: { scopeType: string }) => g.scopeType === "school")).toBe(true);
  });

  it("a user disabled while signed in loses access at once", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    expect((await call(f, "GET", "/api/v1/me", { jar })).statusCode).toBe(200);
    await f.t.owner.query("update users set is_active = false where id = $1", [u.id]);
    expect((await call(f, "GET", "/api/v1/me", { jar })).statusCode).toBe(401);
  });
});
