import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, freshIp, makeUser, randomPassword, signIn, startFixture, type Fixture } from "./support/appFixture";

let f: Fixture;
beforeAll(async () => {
  f = await startFixture();
  f.app.post("/api/v1/_boom", async () => {
    throw new Error("boom");
  });
});
afterAll(async () => { await f.close(); });

const lines = () => f.logs.flatMap((l) => l.split("\n")).filter(Boolean);

describe("logs hold no personal data (03-auth-security §8)", () => {
  it("a full sign-in, refresh, wrong password and logout leave no secret, email, token or cookie", async () => {
    f.logs.length = 0;
    const u = await makeUser(f);
    const wrong = randomPassword();
    await signIn(f, u, freshIp(), wrong);
    const { jar, ip } = await signIn(f, u);
    await call(f, "GET", "/api/v1/me?search=" + encodeURIComponent(u.fullName), { jar, ip });
    await call(f, "POST", "/api/v1/auth/refresh", { jar, ip });
    await call(f, "POST", "/api/v1/auth/logout", { jar, ip });
    const all = f.logs.join("");
    expect(all.length).toBeGreaterThan(100);
    for (const secret of [u.password, wrong, u.email, u.fullName, ...Object.values(jar)])
      expect(all, `log leaks ${secret.slice(0, 4)}…`).not.toContain(secret);
    expect(all).not.toContain("cookie");
    expect(all).not.toContain("set-cookie");
    expect(all).not.toContain("tb_access");
    expect(all).not.toContain("authorization");
  });

  it("logs the route as a template, without the query string, the url or the user's own words", async () => {
    f.logs.length = 0;
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    await call(f, "GET", "/api/v1/me?search=سر-خاص", { jar, ip });
    const entry = lines().map((l) => JSON.parse(l) as Record<string, unknown>).find((e) => e.route === "/api/v1/me");
    expect(entry).toBeDefined();
    expect(entry).toMatchObject({ method: "GET", status: 200, userId: u.id });
    expect(typeof entry?.requestId).toBe("string");
    expect(typeof entry?.ms).toBe("number");
    expect(lines().join("")).not.toContain("سر-خاص");
    expect(lines().join("")).not.toContain("search=");
  });

  it("a server error logs the cause but never the request body", async () => {
    f.logs.length = 0;
    const u = await makeUser(f);
    const { jar, ip } = await signIn(f, u);
    const secret = randomPassword();
    const res = await call(f, "POST", "/api/v1/_boom", { jar, ip, body: { password: secret, phone: "+249912345678" } });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.message).not.toContain("boom");
    const all = f.logs.join("");
    expect(all).toContain("boom");
    expect(all).not.toContain(secret);
    expect(all).not.toContain("249912345678");
  });

  it("pino blanks the sensitive paths even if someone logs them by mistake", async () => {
    f.logs.length = 0;
    f.app.log.info({
      req: { headers: { cookie: "tb_access=abc", authorization: "Bearer zzz", "x-csrf-token": "csrf-value" } },
      body: { password: "p-1", newPassword: "p-2", currentPassword: "p-3" },
      user: { email: "a@b.example", phone: "+249900000000", fullName: "اسم كامل", documentNumber: "D-123" },
    }, "oops");
    const out = f.logs.join("");
    for (const leak of ["abc", "zzz", "csrf-value", "p-1", "p-2", "p-3", "a@b.example", "249900000000", "اسم كامل", "D-123"])
      expect(out, leak).not.toContain(leak);
    expect(out).toContain("[Redacted]");
  });
});
