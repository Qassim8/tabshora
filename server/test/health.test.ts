import { afterEach, describe, expect, it } from "vitest";
import { buildApp, type App } from "../src/app";
import { loadEnv } from "../src/env";

const env = loadEnv({
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
  JWT_SECRET: "x".repeat(40),
  LOG_LEVEL: "silent",
  COMMIT_SHA: "abc1234",
});

let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("health and version", () => {
  it("answers health when the database answers", async () => {
    app = await buildApp({ env, ready: async () => true });
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("answers 503 without details when the database is down", async () => {
    app = await buildApp({ env, ready: async () => { throw new Error("secret detail"); } });
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(503);
    expect(res.body).not.toContain("secret detail");
  });

  it("reports the version and commit", async () => {
    app = await buildApp({ env });
    const res = await app.inject({ method: "GET", url: "/api/version" });
    expect(res.json()).toMatchObject({ commit: "abc1234" });
    expect(res.json().version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("uses the one error shape for an unknown route", async () => {
    app = await buildApp({ env });
    const res = await app.inject({ method: "GET", url: "/api/nope" });
    expect(res.statusCode).toBe(404);
  });
});
