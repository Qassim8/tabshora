/**
 * The mock side of the parity harness (see parityTypes.ts). The server's
 * vitest config replaces this module with the http side.
 */
import { resetDb, resetEmptyDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { SEED_NOW } from "@/mocks/seed";
import { createMockServices } from "@/services/mock";
import type { Id } from "@/shared/schemas";
import type {
  Parity,
  ParityFactory,
  ParityKind,
  Probe,
} from "./parityTypes";

export type { Parity, ParityFactory, ParityKind, ParityOptions, Probe } from "./parityTypes";

const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
  Object.entries(where).every(([k, v]) => row[k] === v);

/** The empty school as a `Seed`: only `db` and the owner exist (see ParityOptions.dataset). */
const emptyAsSeed = (e: { db: Seed["db"]; ownerId: Id }): Seed =>
  ({ db: e.db, users: { owner: e.ownerId }, scenarios: {} }) as unknown as Seed;

const makeMock: ParityFactory = async (options) => {
  const modules = options?.modules ?? "all";
  const seed: Seed =
    options?.dataset === "empty"
      ? emptyAsSeed(resetEmptyDb(modules))
      : resetDb(modules);
  const db = seed.db;
  let actor: Id | null = null;
  const probe: Probe = {
    rows: async (table, where = {}) => {
      const raw = db[table] as unknown;
      const rows = (Array.isArray(raw) ? raw : [raw]) as Record<string, unknown>[];
      return structuredClone(rows.filter((r) => matches(r, where))) as never;
    },
  };
  const parity: Parity = {
    kind: "mock",
    seed,
    services: createMockServices({
      getDb: () => db,
      getActorId: () => actor,
      minDelay: 0,
      maxDelay: 0,
      now: () => new Date(SEED_NOW),
    }),
    as: async (who) => {
      actor = seed.users[who];
    },
    signIn: async (email, password) => {
      const r = await parity.services.session.login({ email, password });
      actor = r.userId;
      return r;
    },
    actorId: () => actor,
    probe,
    arrange: {
      financePolicy: async (patch) => {
        Object.assign(db.school.financePolicy, patch);
      },
      update: async (table, id, patch) => {
        Object.assign(table === "school" ? db.school : (db[table].find((r) => r.id === id) ?? {}), patch);
      },
      insert: async (table, row) => {
        (db[table] as unknown as Record<string, unknown>[]).push(structuredClone(row));
      },
      lockAccount: async (userId, lockedUntil) => {
        db.accountLocks.push({ userId, lockedUntil, failedLogins: 5 });
      },
      grantToRole: async (roleKey, resource, actions) => {
        const roleId = db.roles.find((r) => r.key === roleKey)?.id ?? "";
        for (const action of actions) db.permissions.push({ id: crypto.randomUUID(), roleId, resource, action });
      },
    },
    close: async () => undefined,
  };
  return parity;
};

/** What `describe.each` runs a service test against in this environment. */
export const parityTargets: ReadonlyArray<readonly [ParityKind, ParityFactory]> = [
  ["mock", makeMock],
];
