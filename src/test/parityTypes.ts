/**
 * The contract between a service test and the thing it runs against.
 * The same test file runs on the mock (root `npm test`) and on the real
 * server (`npm run server:test`); only `@/test/parity` differs: the root
 * resolves it to the mock, the server's vitest config to an in-process
 * Fastify on PostgreSQL (05-delivery-plan §3).
 */
import type { Seed } from "@/mocks/seed";
import type { MockDb } from "@/mocks/types";
import type { ModuleKey } from "@/shared/modules";
import type { FinancePolicy, Id, IsoDateTime, LoginResult, PermissionAction, Resource } from "@/shared/schemas";
import type { Services } from "@/services/contracts";

export type ParityKind = "mock" | "http";

export type ParityOptions = {
  /** Modules on for the installation (default: all, as the mock tests did). */
  modules?: ModuleKey[] | "all";
  /**
   * "full" (default): the multi-branch school the tests are written against.
   * "empty": a new school (one branch, the owner and nothing else); `seed`
   * then holds only `db` and `users.owner`.
   */
  dataset?: "full" | "empty";
};

/** Reads of what was persisted, the same on both sides. */
export type Probe = {
  /**
   * Rows of a table, named like the mock's tables (`auditLogs`, `users`…),
   * filtered by equality on camelCase fields. Values are the contract's
   * (IsoDate strings, numbers for money), not the driver's. Rows come in
   * insertion order (the audit log by time, then insertion). `school` gives
   * the one settings row.
   */
  rows<T = Record<string, unknown>>(
    table: keyof MockDb,
    where?: Record<string, unknown>,
  ): Promise<T[]>;
};

/**
 * Setting the scene without the screen that does it in the product (the
 * finance settings are B2-4): the test states a policy, both sides apply it.
 */
export type Arrange = {
  /** Merges these fields into the school's finance policy. */
  financePolicy(patch: Partial<FinancePolicy>): Promise<void>;
  /** Writes these fields on one row, as if it had been so all along. */
  update(table: "academicYears" | "guardians" | "school", id: Id, patch: Record<string, unknown>): Promise<void>;
  /** Adds reference rows no screen creates (currencies, exchange rates). */
  insert(table: "currencies" | "exchangeRates", row: Record<string, unknown>): Promise<void>;
  /** Locks this account until then, as wrong passwords would (the demo has none). */
  lockAccount(id: Id, until: IsoDateTime): Promise<void>;
  /** Gives a role these rights, as if the school had defined it so. */
  grantToRole(roleKey: string, resource: Resource, actions: PermissionAction[]): Promise<void>;
};

export type Parity = {
  kind: ParityKind;
  /** The scenario: users, ids and the rows both sides were loaded from. Read only. */
  seed: Seed;
  services: Services;
  /** Calls as this seeded user from now on (the mock sets the actor; http signs in). */
  as(who: keyof Seed["users"]): Promise<void>;
  /** Signs in with an email and a password; the calls are made as them from now on. */
  signIn(email: string, password: string): Promise<LoginResult>;
  /** The id of the user the calls are made as, or null. */
  actorId(): Id | null;
  probe: Probe;
  arrange: Arrange;
  close(): Promise<void>;
};

export type ParityFactory = (options?: ParityOptions) => Promise<Parity>;
