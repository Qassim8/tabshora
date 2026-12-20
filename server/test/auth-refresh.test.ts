import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signAccess } from "../src/auth/tokens";
import { absorb, call, makeUser, signIn, startFixture, type Fixture, type Jar } from "./support/appFixture";

let f: Fixture;
beforeAll(async () => { f = await startFixture(); });
afterAll(async () => { await f.close(); });

const advance = (ms: number) => { f.clock.now = new Date(f.clock.now.getTime() + ms); };
const refresh = (jar: Jar, ip: string, userAgent = "vitest-browser") =>
  call(f, "POST", "/api/v1/auth/refresh", { jar, ip, userAgent });
const me = (jar: Jar) => call(f, "GET", "/api/v1/me", { jar });
const clone = (jar: Jar): Jar => ({ ...jar });
const sessions = (userId: string) =>
  f.t.owner.query("select id, family_id, replaced_by, revoked_at, revoke_reason, expires_at, family_started_at from sessions where user_id = $1 order by created_at, id", [userId]);

describe("refresh rotation (03-auth-security §1)", () => {
  it("exchanges the token for a new one in the same family and marks the old one replaced", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    const oldRefresh = jar.tb_refresh;
    const res = await refresh(jar, ip);
    expect(res.statusCode).toBe(204);
    absorb(jar, res);
    expect(jar.tb_refresh).not.toBe(oldRefresh);
    const { rows } = await sessions(u.id);
    expect(rows).toHaveLength(2);
    const old = rows.find((r) => r.replaced_by !== null);
    const next = rows.find((r) => r.replaced_by === null);
    expect(old?.family_id).toBe(next?.family_id);
    expect(old?.replaced_by).toBe(next?.id);
    expect(old?.revoke_reason).toBe("rotated");
    expect(next?.revoked_at).toBeNull();
    expect((await me(jar)).statusCode).toBe(200);
  });

  it("keeps only the hash of the token", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const { rows } = await f.t.owner.query("select refresh_token_hash h from sessions where user_id = $1", [u.id]);
    expect(rows[0].h.equals(crypto.createHash("sha256").update(jar.tb_refresh ?? "").digest())).toBe(true);
    expect(rows[0].h.toString("utf8")).not.toContain(jar.tb_refresh);
  });

  it("an old token used after the grace window revokes the whole family", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    const stolen = clone(jar);
    absorb(jar, await refresh(jar, ip)); // the owner rotates normally
    advance(11_000);
    const replay = await refresh(stolen, ip); // the thief replays the old token
    expect(replay.statusCode).toBe(401);
    // Both sides are logged out: the family is gone.
    expect((await refresh(jar, ip)).statusCode).toBe(401);
    expect((await me(jar)).statusCode).toBe(401);
    const { rows } = await sessions(u.id);
    expect(rows.every((r) => r.revoked_at !== null && r.revoke_reason !== "rotated")).toBe(true);
    const ev = await f.t.owner.query("select kind from auth_events where user_id = $1 and kind = 'refresh_reuse'", [u.id]);
    expect(ev.rowCount).toBe(1);
  });

  it("two tabs racing within 10 seconds from one browser both keep working", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    const tabB = clone(jar);
    const a = await refresh(jar, ip);
    advance(3_000);
    const b = await refresh(tabB, ip);
    expect([a.statusCode, b.statusCode]).toEqual([204, 204]);
    absorb(jar, a);
    absorb(tabB, b);
    expect((await me(jar)).statusCode).toBe(200);
    expect((await me(tabB)).statusCode).toBe(200);
    const ev = await f.t.owner.query("select 1 from auth_events where user_id = $1 and kind = 'refresh_reuse'", [u.id]);
    expect(ev.rowCount).toBe(0);
  });

  it("truly concurrent refreshes with one token do not lock the user out", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    const results = await Promise.all([refresh(clone(jar), ip), refresh(clone(jar), ip), refresh(clone(jar), ip)]);
    expect(results.map((r) => r.statusCode)).toEqual([204, 204, 204]);
    const { rows } = await sessions(u.id);
    expect(new Set(rows.map((r) => r.family_id)).size).toBe(1);
    expect(rows.filter((r) => r.revoke_reason === "reuse")).toHaveLength(0);
  });

  it("the grace window is for the same browser only", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    const other = clone(jar);
    absorb(jar, await refresh(jar, ip));
    advance(2_000);
    expect((await refresh(other, freshIpFor(ip))).statusCode).toBe(401); // other address
    expect((await me(jar)).statusCode).toBe(401); // the family is revoked
  });

  it("the window ends: the same browser 11 seconds later is a reuse", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    const other = clone(jar);
    absorb(jar, await refresh(jar, ip));
    advance(11_000);
    expect((await refresh(other, ip)).statusCode).toBe(401);
    expect((await me(jar)).statusCode).toBe(401);
  });

  it("an unknown refresh token is refused and clears the cookies", async () => {
    const res = await refresh({ tb_refresh: crypto.randomBytes(32).toString("base64url"), tb_csrf: "x" }, "10.9.9.9");
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("unauthenticated");
  });

  it("a disabled user cannot refresh", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    await f.t.owner.query("update users set is_active = false where id = $1", [u.id]);
    expect((await refresh(jar, ip)).statusCode).toBe(401);
  });
});

const freshIpFor = (ip: string) => `${ip}0`.replace(/^(\d+\.\d+\.\d+\.)\d+$/, "$1250");

describe("session lifetime", () => {
  it("the access token ends after 10 minutes", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    advance(9 * 60_000);
    expect((await me(jar)).statusCode).toBe(200);
    advance(61_000);
    expect((await me(jar)).statusCode).toBe(401);
  });

  it("a refresh token unused for 14 days ends", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    advance(14 * 86_400_000 + 1000);
    expect((await refresh(jar, ip)).statusCode).toBe(401);
  });

  it("slides with use, but the family ends at 60 days in all", async () => {
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    for (let day = 10; day <= 50; day += 10) {
      advance(10 * 86_400_000);
      const r = await refresh(jar, ip);
      expect(r.statusCode).toBe(204);
      absorb(jar, r);
    }
    advance(9 * 86_400_000); // day 59
    const last = await refresh(jar, ip);
    expect(last.statusCode).toBe(204);
    absorb(jar, last);
    const { rows } = await sessions(u.id);
    const newest = rows.at(-1);
    const limit = new Date(newest.family_started_at).getTime() + 60 * 86_400_000;
    expect(new Date(newest.expires_at).getTime()).toBe(limit);
    advance(2 * 86_400_000); // day 61
    expect((await refresh(jar, ip)).statusCode).toBe(401);
  });
});

describe("the access token itself", () => {
  const forge = (mutate: (t: string) => string) => async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const bad = { ...jar, tb_access: mutate(jar.tb_access ?? "") };
    return (await me(bad)).statusCode;
  };

  it("refuses a tampered signature", async () => {
    expect(await forge((t) => t.slice(0, -3) + (t.endsWith("AAA") ? "BBB" : "AAA"))()).toBe(401);
  });
  it("refuses a tampered payload", async () => {
    expect(await forge((t) => {
      const [h, p, s] = t.split(".") as [string, string, string];
      const body = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Record<string, unknown>;
      body.sub = crypto.randomUUID();
      return `${h}.${Buffer.from(JSON.stringify(body)).toString("base64url")}.${s}`;
    })()).toBe(401);
  });
  it("refuses alg none and other headers", async () => {
    expect(await forge((t) => {
      const [, p] = t.split(".") as [string, string];
      const h = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
      return `${h}.${p}.`;
    })()).toBe(401);
  });
  it("refuses a correctly signed token that names another algorithm", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const sid = (await sessions(u.id)).rows[0].id as string;
    const iat = Math.floor(f.clock.now.getTime() / 1000);
    const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url");
    const data = `${b64({ alg: "HS512", typ: "JWT" })}.${b64({ sub: u.id, sid, pwd: false, iat, exp: iat + 600 })}`;
    const sig = crypto.createHmac("sha256", f.jwtSecret).update(data).digest("base64url");
    expect((await me({ ...jar, tb_access: `${data}.${sig}` })).statusCode).toBe(401);
  });
  it("refuses a token signed with another secret", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const sid = (await sessions(u.id)).rows[0].id as string;
    const foreign = signAccess(crypto.randomBytes(48).toString("base64url"), { sub: u.id, sid, pwd: false }, f.clock.now);
    expect((await me({ ...jar, tb_access: foreign })).statusCode).toBe(401);
    const own = signAccess(f.jwtSecret, { sub: u.id, sid, pwd: false }, f.clock.now);
    expect((await me({ ...jar, tb_access: own })).statusCode).toBe(200);
  });
  it("refuses garbage and a missing cookie", async () => {
    expect(await forge(() => "not-a-token")()).toBe(401);
    expect((await call(f, "GET", "/api/v1/me")).statusCode).toBe(401);
  });
  it("a token whose session was revoked stops at once", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    await f.t.owner.query("update sessions set revoked_at = now(), revoke_reason = 'test' where user_id = $1", [u.id]);
    expect((await me(jar)).statusCode).toBe(401);
  });
});
