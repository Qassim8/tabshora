import { sql } from "kysely";
import type { Tx } from "./index";

/**
 * Lock order (docs/server/04-transactions.md §0.2): families, then cashboxes,
 * then the receipt counter; inside one kind, by ascending key. Always taking
 * them in this order makes two operations unable to wait on each other.
 */
export const LOCK_ORDER = ["family_accounts", "cashboxes", "receipt_counters"] as const;

export type CounterKey = { branchId: string; academicYearId: string };
export type LockPlan = {
  families?: readonly string[];
  cashboxes?: readonly string[];
  /**
   * `share` for writing into the ledger: receipts of one cashbox do not wait on
   * each other, only on closing its day, which takes the row for itself.
   */
  cashboxMode?: "update" | "share";
  receiptCounters?: readonly CounterKey[];
};
export type Locked = { families: number; cashboxes: number; receiptCounters: number };

const sorted = (ids: readonly string[] | undefined) => [...new Set(ids ?? [])].sort();

/**
 * Takes every row lock of the plan in the fixed order. Returns how many rows
 * were locked per kind; a missing row is the caller's not_found to raise.
 */
export async function lockInOrder(tx: Tx, plan: LockPlan): Promise<Locked> {
  const out: Locked = { families: 0, cashboxes: 0, receiptCounters: 0 };

  const families = sorted(plan.families);
  if (families.length > 0)
    out.families = (
      await sql`select id from family_accounts where id = any(${families}::uuid[]) order by id for update`.execute(tx)
    ).rows.length;

  const cashboxes = sorted(plan.cashboxes);
  if (cashboxes.length > 0)
    out.cashboxes = (
      await sql`select id from cashboxes where id = any(${cashboxes}::uuid[]) order by id ${plan.cashboxMode === "share" ? sql`for share` : sql`for update`}`.execute(tx)
    ).rows.length;

  const counters = [
    ...new Map(
      (plan.receiptCounters ?? []).map((c) => [`${c.branchId}/${c.academicYearId}`, c]),
    ).values(),
  ].sort((a, b) =>
    a.branchId === b.branchId
      ? a.academicYearId.localeCompare(b.academicYearId)
      : a.branchId.localeCompare(b.branchId),
  );
  for (const c of counters)
    out.receiptCounters += (
      await sql`select 1 from receipt_counters where branch_id = ${c.branchId} and academic_year_id = ${c.academicYearId} for update`.execute(tx)
    ).rows.length;

  return out;
}
