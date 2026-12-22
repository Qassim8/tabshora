/**
 * What the setup services share: the per-request context, row → contract
 * mapping (timestamps as ISO strings, dates as YYYY-MM-DD), and the "does this
 * table exist yet" probes. Used-row rules (a grade used by fees, a branch with
 * receipts…) look at tables that arrive in later tasks; until then the probe
 * answers "nothing uses it", and the rule starts biting by itself the day the
 * table exists (no code change, and a test per rule in that task).
 */
import { sql } from "kysely";
import { validation } from "@/shared/errors";
import type { ModuleKey } from "@/shared/modules";
import type { Db, Tx } from "../../db";
import type { MoneySource } from "../fees/money";
import type { Actor } from "../grants";

export type Ctx = {
  db: Db;
  actor: Actor;
  modules: readonly ModuleKey[];
  now: Date;
  requestId: string | null;
  /** Where the families' paid money comes from; default: nothing is paid yet (B3). */
  money?: MoneySource;
};

/** `Date` (timestamptz) or a string → ISO string with offset. */
export const ts = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();
export const tsN = (v: Date | string | null): string | null => (v === null ? null : ts(v));

/** A `date` column: the pool parser gives "YYYY-MM-DD"; a Date is read in UTC. */
export const day = (v: Date | string): string =>
  typeof v === "string" ? v.slice(0, 10) : v.toISOString().slice(0, 10);

/** numeric(20,10) → the shortest decimal text ("3.7500000000" → "3.75"). */
export const decimalText = (v: string): string =>
  v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v;

export const blankToNull = (v: string | null): string | null =>
  v === null || v.trim() === "" ? null : v.trim();

export const firstIssue = (e: { issues: { message: string }[] }): string =>
  e.issues[0]?.message ?? "بيانات غير صالحة";

/** Services never trust the route: the shared schema runs again here. */
export function parse<T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } },
  raw: unknown,
): T {
  const r = schema.safeParse(raw);
  if (!r.success) throw validation(firstIssue(r.error));
  return r.data;
}

export async function tableExists(db: Db | Tx, name: string): Promise<boolean> {
  const r = await sql<{ t: string | null }>`select to_regclass(${`public.${name}`})::text as t`.execute(db);
  return r.rows[0]?.t != null;
}

/** True when the table exists and has at least one row. */
export async function anyRow(db: Db | Tx, table: string): Promise<boolean> {
  if (!(await tableExists(db, table))) return false;
  const r = await sql<{ e: boolean }>`select exists(select 1 from ${sql.table(table)}) as e`.execute(db);
  return r.rows[0]?.e === true;
}

/** Runs `query` only when every table it reads exists; otherwise `fallback`. */
export async function whenTables<T>(
  db: Db | Tx,
  tables: readonly string[],
  query: () => Promise<T>,
  fallback: T,
): Promise<T> {
  for (const t of tables) if (!(await tableExists(db, t))) return fallback;
  return query();
}

/** Setup changes (years, structure) take one lock so two screens cannot interleave. */
export async function lockSetup(tx: Tx, what: "years" | "structure" | "branches"): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtext(${`tabshora:setup:${what}`}))`.execute(tx);
}
