/**
 * The http side of the parity harness (replaces `src/test/parity.ts` in the
 * server's vitest config). Each test gets its own database cloned from a
 * template that holds the mock seed (via seedToSql), a real Fastify app on
 * it, and the client's own `createHttpServices` talking to it in process.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type pg from "pg";
import { afterAll } from "vitest";
import { buildSeed, SEED_NOW, type Seed } from "@/mocks/seed";
import { buildEmptySeed } from "@/mocks/seedEmpty";
import { moduleRegistry } from "@/shared/modules";
import { createHttpServices } from "@/services/http";
import type { Id } from "@/shared/schemas";
import type { Parity, ParityFactory, ParityKind, ParityOptions, Probe } from "@/test/parityTypes";

export type { Parity, ParityFactory, ParityKind, ParityOptions, Probe } from "@/test/parityTypes";
import { hashPassword } from "../../src/auth/passwordHash";
import { parseReceiptKeys } from "../../src/env";
import {
  ORIGIN,
  RECEIPT_KEYS,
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
type Dataset = NonNullable<ParityOptions["dataset"]>;
type Template = { name: string; filesDir: string; dropAdmin: () => Promise<void> };
const seeds = new Map<Dataset, Seed>();
const templates = new Map<Dataset, Promise<Template>>();
const pendingDrops: Promise<unknown>[] = [];

/** Built once per test file and dataset: the seed is read-only on this side. */
function theSeed(d: Dataset): Seed {
  let s = seeds.get(d);
  if (!s) {
    if (d === "empty") {
      const e = buildEmptySeed();
      s = { db: e.db, users: { owner: e.ownerId }, scenarios: {} } as unknown as Seed;
    } else s = buildSeed();
    seeds.set(d, s);
  }
  return s;
}

/** The seeded database every test of this file (and dataset) clones. */
function seededTemplate(d: Dataset): Promise<Template> {
  let p = templates.get(d);
  if (!p) {
    p = (async () => {
      const t = await createTestDb();
      const filesDir = mkdtempSync(path.join(tmpdir(), "tb-files-"));
      await seedToSql(t.owner, theSeed(d).db, {
        passwordHash: await hashPassword(TEST_PASSWORD),
        filesDir,
        receiptKeys: parseReceiptKeys(RECEIPT_KEYS),
      });
      await t.release();
      return { name: t.name, filesDir, dropAdmin: t.drop };
    })();
    templates.set(d, p);
  }
  return p;
}

const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** pg parsers for the probe: dates stay 'YYYY-MM-DD', timestamps ISO, int8 numbers. */
const types = {
  getTypeParser: (oid: number): ((v: string) => unknown) => {
    if (oid === 1082) return (v) => v;
    if (oid === 1184 || oid === 1114) return (v) => new Date(v).toISOString();
    if (oid === 20) return (v) => Number(v);
    if (oid === 16) return (v) => v === "t";
    if (oid === 23 || oid === 21) return (v) => Number(v);
    if (oid === 3802 || oid === 114) return (v) => JSON.parse(v) as unknown;
    return (v) => v;
  },
} as unknown as pg.CustomTypesConfig;

/** MockDb keys whose table has another name. */
const TABLE_OF: Record<string, string> = { school: "school_settings" };

/** Rows as the contract gives them, where the columns are spread out. */
const SHAPE_OF: Record<string, (row: Record<string, unknown>) => Record<string, unknown>> = {
  payment_lines: ({ foreignCurrency, foreignAmountMinor, foreignRate, ...row }) => ({
    ...row,
    foreign:
      foreignCurrency === null
        ? null
        : { currency: foreignCurrency, amountMinor: foreignAmountMinor, rate: String(Number(foreignRate)) },
  }),
};

function probeOf(owner: pg.Pool): Probe {
  return {
    rows: async (table, where = {}) => {
      const keys = Object.keys(where);
      const name = TABLE_OF[String(table)] ?? snake(String(table));
      // Insertion order, like the mock's arrays; the audit log by time first.
      // An approval moves the payment's row, so receipts go by when they were made.
      const order =
        name === "audit_logs" ? " order by at, ctid" : name === "payments" ? " order by created_at, ctid" : " order by ctid";
      const text = `select * from ${name}${
        keys.length ? ` where ${keys.map((k, i) => `${snake(k)} = $${i + 1}`).join(" and ")}` : ""
      }${order}`;
      const r = await owner.query({ text, values: keys.map((k) => where[k]), types });
      const shape = SHAPE_OF[name] ?? ((row) => row);
      return r.rows.map((row: Record<string, unknown>) =>
        shape(Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v]))),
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
  const dataset = options?.dataset ?? "full";
  const s = theSeed(dataset);
  const modules = options?.modules ?? "all";
  const template = await seededTemplate(dataset);
  const f = await startFixture({
    template: template.name,
    filesDir: template.filesDir,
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
    signIn: async (email, password) => {
      // In a jar of its own, so a refused sign-in leaves the caller signed in.
      const before = actor;
      const fresh: Jar = {};
      const trying = `trying ${email}`;
      jars.set(trying, fresh);
      actor = trying;
      try {
        const r = await services.session.login({ email, password });
        jars.set(r.userId, fresh);
        actor = r.userId;
        return r;
      } catch (e) {
        actor = before;
        throw e;
      } finally {
        jars.delete(trying);
      }
    },
    actorId: () => actor,
    probe: probeOf(f.t.owner),
    arrange: {
      financePolicy: async (patch) => {
        await f.t.owner.query("update school_settings set finance_policy = finance_policy || $1::jsonb", [JSON.stringify(patch)]);
      },
      update: async (table, id, patch) => {
        const keys = Object.keys(patch);
        const set = keys.map((k, i) => `${snake(k)} = $${i + 2}`).join(", ");
        await f.t.owner.query(`update ${TABLE_OF[table] ?? snake(table)} set ${set} where id = $1`, [id, ...keys.map((k) => patch[k])]);
      },
      insert: async (table, row) => {
        const keys = Object.keys(row);
        await f.t.owner.query(
          `insert into ${snake(table)} (${keys.map(snake).join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")})`,
          keys.map((k) => row[k]),
        );
      },
      lockAccount: async (id, until) => {
        await f.t.owner.query("update users set locked_until = $2 where id = $1", [id, until]);
      },
      grantToRole: async (roleKey, resource, actions) => {
        for (const action of actions)
          await f.t.owner.query("insert into permissions (role_id, resource, action) select id, $2, $3 from roles where key = $1", [
            roleKey,
            resource,
            action,
          ]);
        f.app.grants.invalidate();
      },
    },
    close: async () => {
      // The app stops now; dropping the database waits until the file is done (it is the slow part).
      await f.app.close();
      pendingDrops.push(f.t.drop().catch(() => undefined));
    },
  };
  // For the server-only tests: raw SQL as the owner (to show what the schema itself
  // refuses), and the app with its clock and files directory.
  return Object.assign(parity, { rawPool: f.t.owner, fixture: f });
};

export const parityTargets: ReadonlyArray<readonly [ParityKind, ParityFactory]> = [
  ["http", makeHttp],
];

/** After the file: remove the seeded template database. */
afterAll(async () => {
  await Promise.all(pendingDrops.splice(0));
  const all = [...templates.values()];
  templates.clear();
  for (const p of all) {
    const t = await p;
    await t.dropAdmin();
    rmSync(t.filesDir, { recursive: true, force: true });
  }
});
