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
    // Every value is unique: a short one ("p-1") also matches a host name such as "ip-10-0-131-24".
    const secrets = (group: string, ...names: string[]) =>
      Object.fromEntries(names.map((n) => [n, `LEAK-${group}-${n}`]));
    const passwords = ["password", "newPassword", "currentPassword"];
    const logged = {
      req: { headers: secrets("req", "cookie", "authorization", "x-csrf-token") },
      res: { headers: secrets("res", "set-cookie") },
      body: secrets("body", ...passwords),
      user: secrets("user", ...passwords, "temporaryPassword", "phone", "email", "fullName", "documentNumber", "token"),
    };
    // Fastify's own serializers drop the headers before redaction, which would hide a missing
    // path: here they are let through, so only `redact` stands between them and the log.
    const asIs = (v: unknown) => v;
    f.app.log.child({}, { serializers: { req: asIs, res: asIs } }).info(logged, "oops");
    const blank = (o: object) => Object.fromEntries(Object.keys(o).map((k) => [k, "[Redacted]"]));
    expect(f.logs.join("")).not.toContain("LEAK-");
    // Each one is there and blanked, not merely absent.
    expect(JSON.parse(lines()[0]!)).toMatchObject({
      req: { headers: blank(logged.req.headers) },
      res: { headers: blank(logged.res.headers) },
      body: blank(logged.body),
      user: blank(logged.user),
    });
  });
});
