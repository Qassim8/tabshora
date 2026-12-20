import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  absorb, call, makeUser, setCookies, signIn, startFixture, type Fixture,
} from "./support/appFixture";

let f: Fixture;
beforeAll(async () => { f = await startFixture(); });
afterAll(async () => { await f.close(); });

describe("session cookies (03-auth-security §1)", () => {
  it("sets the three cookies with exactly the documented attributes", async () => {
    const u = await makeUser(f);
    const { res } = await signIn(f, u);
    expect(res.statusCode).toBe(200);
    const by = Object.fromEntries(setCookies(res).map((c) => [c.name, c]));
    expect(by.tb_access).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/api", maxAge: 600 });
    expect(by.tb_refresh).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict", path: "/api/v1/auth", maxAge: 14 * 86400 });
    expect(by.tb_csrf).toMatchObject({ httpOnly: false, secure: true, sameSite: "Strict", path: "/" });
  });

  it("never puts a token in the response body", async () => {
    const u = await makeUser(f);
    const { res, jar } = await signIn(f, u);
    expect(res.json()).toEqual({ userId: u.id, mustChangePassword: false });
    for (const v of Object.values(jar)) expect(res.body).not.toContain(v);
  });

  it("logout clears all three cookies", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const out = await call(f, "POST", "/api/v1/auth/logout", { jar });
    expect(out.statusCode).toBe(204);
    const cleared = setCookies(out);
    expect(cleared.map((c) => c.name).sort()).toEqual(["tb_access", "tb_csrf", "tb_refresh"]);
    expect(cleared.every((c) => c.value === "" && (c.maxAge === 0 || c.maxAge === undefined))).toBe(true);
    expect(cleared.find((c) => c.name === "tb_refresh")?.path).toBe("/api/v1/auth");
    absorb(jar, out);
    expect((await call(f, "GET", "/api/v1/me", { jar })).statusCode).toBe(401);
  });

  it("a failed sign-in sets no cookie at all", async () => {
    const u = await makeUser(f);
    const { res } = await signIn(f, u, undefined, "definitely-not-it-1");
    expect(res.statusCode).toBe(401);
    expect(setCookies(res)).toEqual([]);
  });
});

describe("CSRF (03-auth-security §2)", () => {
  it("refuses a state-changing request with no Origin or Referer", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const res = await call(f, "POST", "/api/v1/auth/logout", { jar, origin: null });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("forbidden");
  });

  it("refuses another origin, and a sign-in from another origin too", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    expect((await call(f, "POST", "/api/v1/auth/logout", { jar, origin: "https://evil.example" })).statusCode).toBe(403);
    const login = await call(f, "POST", "/api/v1/auth/login", {
      origin: "https://evil.example",
      body: { email: u.email, password: u.password },
    });
    expect(login.statusCode).toBe(403);
    expect(setCookies(login)).toEqual([]);
  });

  it("refuses Sec-Fetch-Site other than same-origin even with the right Origin", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const res = await call(f, "POST", "/api/v1/auth/logout", { jar, headers: { "sec-fetch-site": "cross-site" } });
    expect(res.statusCode).toBe(403);
    const same = await call(f, "POST", "/api/v1/auth/logout", { jar, headers: { "sec-fetch-site": "same-origin" } });
    expect(same.statusCode).toBe(204);
  });

  it("falls back to Referer when there is no Origin", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    const ok = await call(f, "POST", "/api/v1/auth/logout", { jar, origin: null, headers: { referer: "http://localhost:5173/settings" } });
    expect(ok.statusCode).toBe(204);
  });

  it("needs the double-submit token: missing or wrong is refused", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    expect((await call(f, "POST", "/api/v1/auth/logout", { jar, csrf: null })).statusCode).toBe(403);
    expect((await call(f, "POST", "/api/v1/auth/logout", { jar, csrf: "x".repeat(jar.tb_csrf?.length ?? 43) })).statusCode).toBe(403);
    expect((await call(f, "POST", "/api/v1/auth/logout", { jar, csrf: "short" })).statusCode).toBe(403);
    // The session survives the refused attempts.
    expect((await call(f, "GET", "/api/v1/me", { jar })).statusCode).toBe(200);
    expect((await call(f, "POST", "/api/v1/auth/logout", { jar })).statusCode).toBe(204);
  });

  it("applies to refresh and change-password as well", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    expect((await call(f, "POST", "/api/v1/auth/refresh", { jar, csrf: null })).statusCode).toBe(403);
    expect(
      (await call(f, "POST", "/api/v1/auth/change-password", {
        jar, csrf: null, body: { currentPassword: u.password, newPassword: "a perfectly fine new passphrase" },
      })).statusCode,
    ).toBe(403);
  });

  it("GET needs no token", async () => {
    const u = await makeUser(f);
    const { jar } = await signIn(f, u);
    expect((await call(f, "GET", "/api/v1/me", { jar, csrf: null, origin: null })).statusCode).toBe(200);
  });
});
