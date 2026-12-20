/**
 * The http side of the parity harness (replaces `src/test/parity.ts` in the
 * server's vitest config). Each test gets its own database cloned from a
 * template that holds the mock seed (via seedToSql), a real Fastify app on
 * it, and the client's own `createHttpServices` talking to it in process.
 */
import type pg from "pg";
import { afterAll } from "vitest";
import { buildSeed, SEED_NOW, type Seed } from "@/mocks/seed";
import { moduleRegistry } from "@/shared/modules";
import { createHttpServices } from "@/services/http";
import type { Id } from "@/shared/schemas";
import type { Parity, ParityFactory, ParityKind, Probe } from "@/test/parityTypes";
import { hashPassword } from "../../src/auth/passwordHash";
import {
  ORIGIN,
  absorb,
  cookieHeader,
  freshIp,
  randomPassword,
  startFixture,
  type Fixture,
  type Jar,
} from "./appFixture";
import { createTestDb } from "./testDb";
import { seedToSql } from "./seedToSql";

const TEST_PASSWORD = randomPassword();
let seed: Seed | null = null;
let seeded: Promise<{ name: string; dropAdmin: () => Promise<void> }> | null = null;

/** Built once per test file: the seed is read-only on this side. */
const theSeed = (): Seed => (seed ??= buildSeed());

/** The seeded database every test of this file clones. */
function seededTemplate() {
  seeded ??= (async () => {
    const t = await createTestDb();
    await seedToSql(t.owner, theSeed().db, { passwordHash: await hashPassword(TEST_PASSWORD) });
    await t.release();
    return { name: t.name, dropAdmin: t.drop };
  })();
  return seeded;
}

const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** pg parsers for the probe: dates stay 'YYYY-MM-DD', timestamps ISO, int8 numbers. */
const types = {
  getTypeParser: (oid: number): ((v: string) => unknown) => {
    if (oid === 1082) return (v) => v;
    if (oid === 1184 || oid === 1114) return (v) => new Date(v).toISOString();
    if (oid === 20) return (v) => Number(v);
    return (v) => v;
  },
} as unknown as pg.CustomTypesConfig;

function probeOf(owner: pg.Pool): Probe {
  return {
    rows: async (table, where = {}) => {
      const keys = Object.keys(where);
      const text = `select * from ${snake(String(table))}${
        keys.length ? ` where ${keys.map((k, i) => `${snake(k)} = $${i + 1}`).join(" and ")}` : ""
      }`;
      const r = await owner.query({ text, values: keys.map((k) => where[k]), types });
      return r.rows.map((row: Record<string, unknown>) =>
        Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v])),
      ) as never;
    },
  };
}

/** `fetch` that calls the app in process and keeps the cookies like a browser. */
function injectFetch(f: Fixture, jar: () => Jar, ip: string): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const headers: Record<string, string> = { "user-agent": "parity-client", origin: ORIGIN };
    for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>))
      headers[k.toLowerCase()] = v;
    const j = jar();
    if (Object.keys(j).length) headers.cookie = cookieHeader(j);
    const res = await f.app.inject({
      method: (init.method ?? "GET") as "GET",
      url: `${url.pathname}${url.search}`,
      headers,
      remoteAddress: ip,
      ...(typeof init.body === "string" ? { payload: init.body } : {}),
    });
    absorb(j, res);
    const nullBody = res.statusCode === 204 || res.statusCode === 205 || res.statusCode === 304;
    return new Response(nullBody ? null : res.body, {
      status: res.statusCode,
      headers: { "content-type": String(res.headers["content-type"] ?? "application/json") },
    });
  }) as typeof fetch;
}

const makeHttp: ParityFactory = async (options) => {
  const s = theSeed();
  const modules = options?.modules ?? "all";
  const template = await seededTemplate();
  const f = await startFixture({
    template: template.name,
    seedRoles: false,
    modules: (modules === "all" ? moduleRegistry.map((m) => m.key) : modules).join(","),
  });
  f.clock.now = new Date(SEED_NOW);

  const jars = new Map<Id | "none", Jar>([["none", {}]]);
  let actor: Id | null = null;
  const jar = () => {
    const k = actor ?? "none";
    let j = jars.get(k);
    if (!j) jars.set(k, (j = {}));
    return j;
  };
  const ip = freshIp();
  const services = createHttpServices(`${ORIGIN}/api`, {
    fetchFn: injectFetch(f, jar, ip),
    readCookie: (name) => jar()[name] ?? null,
  });

  const parity: Parity = {
    kind: "http",
    seed: s,
    services,
    as: async (who) => {
      const id = s.users[who];
      const user = s.db.users.find((u) => u.id === id);
      if (!user) throw new Error(`parity: no seeded user ${String(who)}`);
      actor = id;
      if (!jar().tb_refresh)
        await services.session.login({ email: user.email, password: TEST_PASSWORD });
    },
    actorId: () => actor,
    probe: probeOf(f.t.owner),
    close: () => f.close(),
  };
  return parity;
};

export const parityTargets: ReadonlyArray<readonly [ParityKind, ParityFactory]> = [
  ["http", makeHttp],
];

/** After the file: remove the seeded template database. */
afterAll(async () => {
  if (!seeded) return;
  const t = await seeded;
  seeded = null;
  await t.dropAdmin();
});
