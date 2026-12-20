/**
 * The mock side of the parity harness (see parityTypes.ts). The server's
 * vitest config replaces this module with the http side.
 */
import { resetDb } from "@/mocks/db";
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

const makeMock: ParityFactory = async (options) => {
  const seed = resetDb(options?.modules ?? "all");
  const db = seed.db;
  let actor: Id | null = null;
  const probe: Probe = {
    rows: async (table, where = {}) => {
      const rows = db[table] as unknown as Record<string, unknown>[];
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
    actorId: () => actor,
    probe,
    close: async () => undefined,
  };
  return parity;
};

/** What `describe.each` runs a service test against in this environment. */
export const parityTargets: ReadonlyArray<readonly [ParityKind, ParityFactory]> = [
  ["mock", makeMock],
];
