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
import { AppError, forbidden, moduleDisabled, network, notFound } from "@/shared/errors";
import { isModuleEnabled, moduleLabel, type ModuleKey } from "@/shared/modules";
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
import { effectiveTimezone, today as todayIn } from "@/shared/dates";

export type MockOptions = {
  getDb: () => MockDb;
  /** Who is calling (in the real API this comes from the session). */
  getActorId: () => Id | null;
  /** Milliseconds; defaults 200..600. Tests pass 0. */
  minDelay?: number;
  maxDelay?: number;
  /** 0..1 chance that a call fails with a network error. */
  failRate?: number;
  /** Clock; "today" is derived from it in the school/branch zone (DEC-011). */
  now?: () => Date;
  random?: () => number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Actor = { user: User; grants: Grant[] };

export function createKernel(opts: MockOptions) {
  const min = opts.minDelay ?? 200;
  const max = opts.maxDelay ?? 600;
  const failRate = opts.failRate ?? 0;
  const random = opts.random ?? Math.random;
  const clock = opts.now ?? (() => new Date());

  /** "Today" in the branch's zone (school zone when branchId is null). */
  function today(branchId: Id | null = null): IsoDate {
    const db = opts.getDb();
    const branch = branchId
      ? db.branches.find((b) => b.id === branchId)
      : undefined;
    return todayIn(effectiveTimezone(db.school, branch), clock());
  }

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

  const answered = new Map<string, { route: string; body: string; result: unknown }>();

  /**
   * A write under the form's key, like the server's `runIdempotent`: a repeat
   * gets the first answer without running again; a failed one leaves no key.
   */
  function write<T>(route: string, key: Id, body: unknown, fn: () => T): Promise<T> {
    return run(() => {
      if (!UUID.test(key))
        throw new AppError("validation", "أعد المحاولة من النموذج؛ ينقص الطلب مفتاح منع التكرار");
      const id = `${actor().user.id}|${key.toLowerCase()}`;
      const text = JSON.stringify(body) ?? "null";
      const before = answered.get(id);
      if (before) {
        if (before.route !== route || before.body !== text)
          throw new AppError("conflict", "مفتاح منع التكرار مستخدم لطلب آخر");
        return before.result as T;
      }
      const result = fn();
      answered.set(id, { route, body: text, result: structuredClone(result) });
      return result;
    });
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

  /**
   * For a row fetched by id: one the actor cannot reach answers not_found,
   * like a missing one, so its existence is not disclosed (02-api §4; the
   * server does the same). Pass the scope of the STORED row.
   */
  function requireRow(
    action: PermissionAction,
    resource: Resource,
    stored: ScopeTarget | undefined,
    what: string,
  ): Actor {
    const a = actor();
    if (!stored || !can(a.grants, action, resource, stored)) throw notFound(what);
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

  /** Pass the branch the operation belongs to, so ctx.today is its date. */
  function opContext(branchId: Id | null = null): OpContext {
    const a = actor();
    return {
      db: opts.getDb(),
      actorId: a.user.id,
      now: clock().toISOString(),
      today: today(branchId),
      newId: () => crypto.randomUUID(),
    };
  }

  /** Throws module_disabled unless the product module is switched on (DEC-019). */
  function requireModule(key: ModuleKey): void {
    if (!isModuleEnabled(opts.getDb().school.enabledModules, key))
      throw moduleDisabled(moduleLabel(key));
  }

  /**
   * All or nothing, like a PostgreSQL transaction: the tables are copied
   * first and put back if `fn` throws anywhere, so a failure half way (or a
   * rejection after some rows were written) leaves no partial data.
   */
  function transaction<T>(fn: () => T): T {
    const db = opts.getDb();
    const snapshot = structuredClone(db);
    try {
      return fn();
    } catch (e) {
      Object.assign(db, snapshot);
      throw e;
    }
  }

  /** Grants of any user (to list who may do something). */
  function grantsOf(userId: Id) {
    const db = opts.getDb();
    return grantsFor(userId, db.userRoles, db.roles, db.permissions);
  }

  return {
    db: opts.getDb,
    run,
    write,
    actor,
    require,
    requireRow,
    access,
    opContext,
    requireModule,
    transaction,
    today,
    /** The clock (exports stamp their date and time with it). */
    now: clock,
    grantsOf,
  };
}

export type Kernel = ReturnType<typeof createKernel>;

/* ---------- paging ---------- */

export function page<T>(
  rows: readonly T[],
  raw: ListParams,
  sorters: Record<string, (a: T, b: T) => number> = {},
  /** Rows that come before the others, in either direction. */
  first: (row: T) => boolean = () => false,
): Paginated<T> {
  const p = ListParams.parse(raw);
  const sorter = p.sortBy ? sorters[p.sortBy] : undefined;
  const sorted = sorter
    ? [...rows].sort((a, b) =>
        p.sortDir === "desc" ? -sorter(a, b) : sorter(a, b),
      )
    : [...rows];
  sorted.sort((a, b) => Number(first(b)) - Number(first(a)));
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

/**
 * A repository whose every operation refuses (module_disabled) while its
 * product module is off. The check runs on each call, so switching a module
 * takes effect at once.
 */
export function guardedByModule<T extends object>(
  k: { requireModule: (key: ModuleKey) => void },
  key: ModuleKey,
  repo: T,
): T {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(repo)) {
    out[name] =
      typeof value === "function"
        ? async (...args: unknown[]) => {
            k.requireModule(key);
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : value;
  }
  return out as T;
}
