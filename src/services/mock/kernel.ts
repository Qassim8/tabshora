/**
 * What every mock repository shares: simulated network (latency + failures),
 * the current actor and their grants, and paging/sorting helpers.
 */
import {
  ListParams,
  type Grant,
  type Id,
  type IsoDate,
  type Paginated,
  type User,
} from "@/shared/schemas";
import { AppError, forbidden, network } from "@/shared/errors";
import {
  accessFilter,
  can,
  grantsFor,
  isEmpty,
  type AccessFilter,
  type ScopeTarget,
} from "@/shared/permissions";
import type { PermissionAction, Resource } from "@/shared/schemas";
import type { MockDb, OpContext } from "@/mocks/types";

export type MockOptions = {
  getDb: () => MockDb;
  /** Who is calling (in the real API this comes from the session). */
  getActorId: () => Id | null;
  /** Milliseconds; defaults 200..600. Tests pass 0. */
  minDelay?: number;
  maxDelay?: number;
  /** 0..1 chance that a call fails with a network error. */
  failRate?: number;
  /** School-local "today". */
  today?: () => IsoDate;
  random?: () => number;
};

export type Actor = { user: User; grants: Grant[] };

export const localToday = (): IsoDate => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export function createKernel(opts: MockOptions) {
  const min = opts.minDelay ?? 200;
  const max = opts.maxDelay ?? 600;
  const failRate = opts.failRate ?? 0;
  const random = opts.random ?? Math.random;
  const today = opts.today ?? localToday;

  const sleep = (ms: number) =>
    ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve();

  /**
   * Simulates a request: waits, maybe fails *before* touching data, then
   * returns a deep copy so callers can never mutate the "database".
   */
  async function run<T>(fn: () => T): Promise<T> {
    await sleep(min + Math.round(random() * Math.max(0, max - min)));
    if (failRate > 0 && random() < failRate) throw network();
    try {
      return structuredClone(fn());
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(
        "validation",
        e instanceof Error ? e.message : "خطأ غير متوقع",
      );
    }
  }

  function actor(): Actor {
    const db = opts.getDb();
    const id = opts.getActorId();
    const user = id
      ? db.users.find((u) => u.id === id && u.isActive)
      : undefined;
    if (!user) throw new AppError("unauthenticated", "يجب تسجيل الدخول");
    return {
      user,
      grants: grantsFor(user.id, db.userRoles, db.roles, db.permissions),
    };
  }

  /** Throws forbidden unless the actor may do `action` on `resource` (at `target`). */
  function require(
    action: PermissionAction,
    resource: Resource,
    target?: ScopeTarget,
  ): Actor {
    const a = actor();
    if (!can(a.grants, action, resource, target)) throw forbidden();
    return a;
  }

  /** Row filter for lists; throws forbidden if the actor sees nothing at all. */
  function access(
    action: PermissionAction,
    resource: Resource,
  ): AccessFilter & { actor: Actor } {
    const a = actor();
    const f = accessFilter(a.grants, action, resource);
    if (isEmpty(f)) throw forbidden();
    return { ...f, actor: a };
  }

  function opContext(): OpContext {
    const a = actor();
    return {
      db: opts.getDb(),
      actorId: a.user.id,
      now: new Date().toISOString(),
      today: today(),
      newId: () => crypto.randomUUID(),
    };
  }

  return { db: opts.getDb, run, actor, require, access, opContext, today };
}

export type Kernel = ReturnType<typeof createKernel>;

/* ---------- paging ---------- */

export function page<T>(
  rows: readonly T[],
  raw: ListParams,
  sorters: Record<string, (a: T, b: T) => number> = {},
): Paginated<T> {
  const p = ListParams.parse(raw);
  const sorter = p.sortBy ? sorters[p.sortBy] : undefined;
  const sorted = sorter
    ? [...rows].sort((a, b) =>
        p.sortDir === "desc" ? -sorter(a, b) : sorter(a, b),
      )
    : [...rows];
  const start = (p.page - 1) * p.pageSize;
  return {
    items: sorted.slice(start, start + p.pageSize),
    total: rows.length,
    page: p.page,
    pageSize: p.pageSize,
  };
}

export const byText =
  <T>(get: (row: T) => string | null) =>
  (a: T, b: T) =>
    (get(a) ?? "").localeCompare(get(b) ?? "", "ar");

export const byNumber =
  <T>(get: (row: T) => number | null) =>
  (a: T, b: T) =>
    (get(a) ?? -Infinity) - (get(b) ?? -Infinity);
