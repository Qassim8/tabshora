import crypto from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import type { LightMyRequestResponse } from "fastify";
import { buildApp, type App } from "../../src/app";
import { hashPassword } from "../../src/auth/passwordHash";
import { createDb, type Db } from "../../src/db";
import { SYSTEM_USER_ID, seedSystemRoles } from "../../src/db/systemRoles";
import { loadEnv } from "../../src/env";
import { createTestDb, type TestDb } from "./testDb";

export const ORIGIN = "http://localhost:5173";

/** A password made for this run only; nothing in the repo is a real password. */
export const randomPassword = (): string => crypto.randomBytes(15).toString("base64url");

/** The receipt keys of this run (the seed's receipts get their codes from them too). */
export const RECEIPT_KEYS = `v1:${crypto.randomBytes(48).toString("base64url")}`;

export type Fixture = {
  t: TestDb;
  db: Db;
  app: App;
  /** The test clock; move `clock.now` to age sessions and locks. */
  clock: { now: Date };
  logs: string[];
  jwtSecret: string;
  /** FILES_DIR of the app. */
  filesDir: string;
  close: () => Promise<void>;
};

export type FixtureOptions = {
  /** ENABLED_MODULES of the app (default: the first release). */
  modules?: string;
  /** Insert the system roles (default). The parity harness loads the seed's own roles. */
  seedRoles?: boolean;
  /** Clone this database instead of the migrated template. */
  template?: string;
  /** FILES_DIR to use (the parity harness keeps the seed's files there); else a temporary one. */
  filesDir?: string;
};

export async function startFixture(opts: FixtureOptions = {}): Promise<Fixture> {
  const t = await createTestDb(opts.template);
  const db = createDb(t.app);
  if (opts.seedRoles !== false) await seedSystemRoles(createDb(t.owner));
  const jwtSecret = crypto.randomBytes(48).toString("base64url");
  const clock = { now: new Date("2027-03-01T08:00:00Z") };
  const logs: string[] = [];
  const logStream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      const line = chunk.toString("utf8");
      logs.push(line);
      // Debug aid: TEST_SHOW_ERRORS=1 prints server errors (level 50) as they happen.
      if (process.env.TEST_SHOW_ERRORS && line.includes('"level":50')) console.error(line.slice(0, 1500));
      cb();
    },
  });
  const filesDir = opts.filesDir ?? mkdtempSync(path.join(tmpdir(), "tb-files-"));
  const env = loadEnv({
    APP_ORIGIN: ORIGIN,
    DATABASE_URL: "postgres://unused@127.0.0.1:1/unused",
    JWT_SECRET: jwtSecret,
    FILE_URL_SECRET: crypto.randomBytes(48).toString("base64url"),
    FILES_DIR: filesDir,
    RECEIPT_TOKEN_KEYS: RECEIPT_KEYS,
    LOG_LEVEL: "info",
    NODE_ENV: "test",
    ...(opts.modules !== undefined ? { ENABLED_MODULES: opts.modules } : {}),
  });
  const app = await buildApp({ env, db, clock: () => clock.now, logStream });
  return {
    t,
    db,
    app,
    clock,
    logs,
    jwtSecret,
    filesDir,
    close: async () => {
      await app.close();
      await t.drop();
      if (!opts.filesDir) rmSync(filesDir, { recursive: true, force: true });
    },
  };
}

let counter = 0;
export type TestUser = { id: string; email: string; password: string; fullName: string };

/** A user with a password known to the test. */
export async function makeUser(
  f: Fixture,
  over: { active?: boolean; mustChange?: boolean; role?: string } = {},
): Promise<TestUser> {
  counter += 1;
  const password = randomPassword();
  const email = `user${counter}.${crypto.randomBytes(3).toString("hex")}@school.example`;
  const fullName = `مستخدم تجريبي ${counter}`;
  const row = await f.db
    .insertInto("users")
    .values({
      fullName,
      email,
      createdBy: SYSTEM_USER_ID,
      passwordHash: await hashPassword(password),
      isActive: over.active ?? true,
      mustChangePassword: over.mustChange ?? false,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (over.role) {
    const role = await f.db.selectFrom("roles").select("id").where("key", "=", over.role).executeTakeFirstOrThrow();
    await f.db
      .insertInto("userRoles")
      .values({ userId: row.id, roleId: role.id, scopeType: "school", scopeId: null, createdBy: SYSTEM_USER_ID })
      .execute();
  }
  return { id: row.id, email, password, fullName };
}

/* ------------------------------------------------------------- requests */

export type Jar = Record<string, string>;

export const cookieHeader = (jar: Jar): string =>
  Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");

/** All Set-Cookie headers of a response, parsed. */
export function setCookies(res: LightMyRequestResponse) {
  return res.cookies.map((c) => ({
    name: c.name,
    value: c.value,
    path: c.path,
    httpOnly: c.httpOnly === true,
    secure: c.secure === true,
    sameSite: c.sameSite,
    maxAge: c.maxAge,
  }));
}

export function absorb(jar: Jar, res: LightMyRequestResponse): Jar {
  for (const c of setCookies(res)) {
    if (c.maxAge === 0 || c.value === "") delete jar[c.name];
    else jar[c.name] = c.value;
  }
  return jar;
}

type Opts = {
  jar?: Jar;
  body?: unknown;
  /** Defaults to the app's origin; null sends none. */
  origin?: string | null;
  csrf?: string | null | "jar";
  ip?: string;
  userAgent?: string;
  headers?: Record<string, string>;
};

export function call(f: Fixture, method: "GET" | "POST", url: string, o: Opts = {}) {
  const jar = o.jar ?? {};
  const headers: Record<string, string> = { "user-agent": o.userAgent ?? "vitest-browser", ...o.headers };
  if (Object.keys(jar).length) headers.cookie = cookieHeader(jar);
  if (o.origin !== null) headers.origin = o.origin ?? ORIGIN;
  const csrf = o.csrf === undefined || o.csrf === "jar" ? (jar.tb_csrf ?? null) : o.csrf;
  if (csrf) headers["x-csrf-token"] = csrf;
  return f.app.inject({
    method,
    url,
    headers,
    remoteAddress: o.ip ?? "10.0.0.1",
    ...(o.body !== undefined ? { payload: o.body as object } : {}),
  });
}

let ipCounter = 0;
/** A fresh client address, so the per-IP limiter never couples two tests. */
export const freshIp = (): string => `10.1.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

/** Signs in and returns the cookie jar and the response. */
export async function signIn(f: Fixture, u: TestUser, ip = freshIp(), password = u.password) {
  const res = await call(f, "POST", "/api/v1/auth/login", { body: { email: u.email, password }, ip });
  const jar = absorb({}, res);
  return { res, jar, ip };
}
