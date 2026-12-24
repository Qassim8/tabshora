import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "../src/env";

const good = {
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
  JWT_SECRET: "x".repeat(40),
  FILE_URL_SECRET: "y".repeat(40),
  FILES_DIR: "./data/files",
  RECEIPT_TOKEN_KEYS: `v1:${"r".repeat(40)}`,
};

describe("loadEnv", () => {
  it("accepts a complete environment and applies defaults", () => {
    const env = loadEnv(good);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe("development");
  });

  it("refuses to start without the signing secret", () => {
    expect(() => loadEnv({ ...good, JWT_SECRET: undefined })).toThrow(EnvError);
  });

  it("refuses a secret shorter than 32 bytes", () => {
    expect(() => loadEnv({ ...good, JWT_SECRET: "short" })).toThrow(EnvError);
  });

  it("never puts a secret value in the error message", () => {
    const leaked = "tiny-secret-value-123";
    try {
      loadEnv({ ...good, JWT_SECRET: leaked, DATABASE_URL: "not-a-url" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EnvError);
      expect(String((e as Error).message)).not.toContain(leaked);
      expect(String((e as Error).message)).toContain("JWT_SECRET");
      expect(String((e as Error).message)).toContain("DATABASE_URL");
    }
  });

  it("rejects an origin with a trailing slash (the CSRF check compares exactly)", () => {
    expect(() => loadEnv({ ...good, APP_ORIGIN: "http://localhost:5173/" })).toThrow(EnvError);
  });

  it("RECEIPT_TOKEN_KEYS: versioned keys, each strong; never named by value", () => {
    const [a, b] = ["a".repeat(40), "b".repeat(40)];
    const keys = loadEnv({ ...good, RECEIPT_TOKEN_KEYS: ` v1:${a}, v2:${b}` }).RECEIPT_TOKEN_KEYS;
    expect([...keys]).toEqual([[1, a], [2, b]]);
    for (const bad of [undefined, "", a, `v0:${a}`, `v10:${a}`, `v1:${a},v1:${b}`, "v1:short-secret"]) {
      const start = () => loadEnv({ ...good, RECEIPT_TOKEN_KEYS: bad });
      expect(start).toThrow(/RECEIPT_TOKEN_KEYS/);
      expect(start).not.toThrow(/short-secret|aaaa/);
    }
  });

  it("ENABLED_MODULES: the first release when empty, else the listed keys (DEC-040)", () => {
    expect(loadEnv(good).ENABLED_MODULES).toEqual(["core", "fees", "cash", "canteen", "attendance"]);
    expect(loadEnv({ ...good, ENABLED_MODULES: "" }).ENABLED_MODULES).toEqual(["core", "fees", "cash", "canteen", "attendance"]);
    expect(
      loadEnv({ ...good, ENABLED_MODULES: " core, fees ,identity,platforms,fees" }).ENABLED_MODULES,
    ).toEqual(["core", "fees", "identity", "platforms"]);
  });

  it("ENABLED_MODULES: an unknown key or an inconsistent set stops the start", () => {
    expect(() => loadEnv({ ...good, ENABLED_MODULES: "core,fess" })).toThrow(/ENABLED_MODULES/);
    expect(() => loadEnv({ ...good, ENABLED_MODULES: "fees,cash" })).toThrow(EnvError); // no core
    expect(() => loadEnv({ ...good, ENABLED_MODULES: "core,platforms" })).toThrow(EnvError); // needs identity
  });
});
