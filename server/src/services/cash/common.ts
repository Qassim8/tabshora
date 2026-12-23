/**
 * What the cash services share (docs/server/04-transactions.md §5–§7): row →
 * contract mapping, who reaches a row, and the part of a cashbox's ledger the
 * rules of `shared/cashDay.ts` need for one day. The expected cash is never
 * stored: it is always computed by those rules from these rows.
 */
import { sql, type Selectable } from "kysely";
import { summarizeCashDay, type ClosingRow } from "@/shared/cashDay";
import { notFound } from "@/shared/errors";
import { can } from "@/shared/permissions";
import type {
  CashDayClosing,
  CashDaySummary,
  CashMovement,
  Cashbox,
  Expense,
  ExpenseCategory,
  Id,
  IsoDate,
  PaymentMethod,
  PermissionAction,
  Resource,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import type { DB } from "../../db/types";
import { listAccess } from "../access";
import { day, ts, tsN, type Ctx } from "../setup/common";

export type Q = Db | Tx;

/** Forbidden without the permission at all, not found when the row is outside the caller's branches (02-api §4). */
export function onBranch(ctx: Ctx, action: PermissionAction, resource: Resource, branchId: Id, what: string): void {
  listAccess(ctx.actor, action, resource);
  if (!can(ctx.actor.grants, action, resource, { branchId })) throw notFound(what);
}

export async function boxAt(q: Q, id: Id): Promise<Cashbox> {
  const r = await q.selectFrom("cashboxes").selectAll().where("id", "=", id).where("archivedAt", "is", null).executeTakeFirst();
  if (!r) throw notFound("الصندوق");
  return boxOf(r);
}

export const boxOf = (r: Selectable<DB["cashboxes"]>): Cashbox => ({
  id: r.id,
  branchId: r.branchId,
  name: r.name,
  currency: r.currency.trim(),
  methods: r.methods as PaymentMethod[],
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
  archivedAt: tsN(r.archivedAt),
});

export const movementOf = (r: Selectable<DB["cashMovements"]>): CashMovement => ({
  id: r.id,
  cashboxId: r.cashboxId,
  branchId: r.branchId,
  direction: r.direction as CashMovement["direction"],
  kind: r.kind as CashMovement["kind"],
  method: r.method as PaymentMethod,
  amountMinor: Number(r.amountMinor),
  currency: r.currency.trim(),
  sourceType: r.sourceType as CashMovement["sourceType"],
  sourceId: r.sourceId,
  occurredOn: day(r.occurredOn),
  reversesMovementId: r.reversesMovementId,
  createdBy: r.createdBy,
  createdAt: ts(r.createdAt),
});

export const expenseOf = (r: Selectable<DB["expenses"]>): Expense => ({
  id: r.id,
  branchId: r.branchId,
  cashboxId: r.cashboxId,
  categoryId: r.categoryId,
  date: day(r.date),
  amountMinor: Number(r.amountMinor),
  currency: r.currency.trim(),
  method: r.method as Expense["method"],
  description: r.description,
  status: r.status as Expense["status"],
  cancelReason: r.cancelReason,
  cancelledBy: r.cancelledBy,
  cancelledAt: tsN(r.cancelledAt),
  cancelledOn: r.cancelledOn === null ? null : day(r.cancelledOn),
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export const categoryOf = (r: Selectable<DB["expenseCategories"]>): ExpenseCategory => ({
  id: r.id,
  name: r.name,
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
  archivedAt: tsN(r.archivedAt),
});

export const closingOf = (r: Selectable<DB["cashDayClosings"]>): CashDayClosing => ({
  id: r.id,
  cashboxId: r.cashboxId,
  branchId: r.branchId,
  date: day(r.date),
  currency: r.currency.trim(),
  openingMinor: Number(r.openingMinor),
  expectedMinor: Number(r.expectedMinor),
  countedMinor: Number(r.countedMinor),
  differenceMinor: Number(r.differenceMinor),
  handedOverMinor: Number(r.handedOverMinor),
  carriedMinor: Number(r.carriedMinor),
  notes: r.notes,
  summary: r.summary as CashDaySummary,
  closedBy: r.closedBy,
  closedAt: ts(r.closedAt),
  reopenedBy: r.reopenedBy,
  reopenedAt: tsN(r.reopenedAt),
  reopenReason: r.reopenReason,
});

/** The live closings the rules look at, and the ledger rows around one day. */
export type Book = {
  closings: (ClosingRow & { id: Id })[];
  movements: CashMovement[];
  /** The live closing of the day itself. */
  closed: { id: Id; date: IsoDate } | null;
};

/**
 * The book of one cashbox for one day, bounded by the closings so it does not
 * grow with the years: the day's own rows in every method, the cash since the
 * closing before it (its opening), and the cash since the last closing (the
 * days still to close). An expense seen on the day comes with all its rows,
 * so what an edit replaced is known (`editedAwayIds`).
 */
export async function bookOf(q: Q, cashboxId: Id, date: IsoDate): Promise<Book> {
  const live = sql`cashbox_id = ${cashboxId} and reopened_at is null`;
  const closings = (
    await sql<{ id: Id; date: Date | string; carriedMinor: number }>`
      select id, date, carried_minor from cash_day_closings
      where ${live} and (date = ${date}::date
        or date = (select max(date) from cash_day_closings where ${live})
        or date = (select max(date) from cash_day_closings where ${live} and date < ${date}::date))
      order by date`.execute(q)
  ).rows.map((c) => ({ id: c.id, date: day(c.date), carriedMinor: Number(c.carriedMinor), reopenedAt: null }));
  const closed = closings.find((c) => c.date === date) ?? null;
  const before = closings.filter((c) => c.date < date).at(-1)?.date ?? null;
  const last = closings.at(-1)?.date ?? null;
  const after = (d: IsoDate | null) => (d === null ? sql`true` : sql`occurred_on > ${d}::date`);
  // A closed day shows its frozen figures: its opening is not computed again.
  const opening = closed ? sql`false` : sql`(method = 'cash' and occurred_on < ${date}::date and ${after(before)})`;
  const rows = (
    await sql<Selectable<DB["cashMovements"]>>`
      select * from cash_movements where cashbox_id = ${cashboxId}
        and (occurred_on = ${date}::date or ${opening} or (method = 'cash' and ${after(last)}))
      order by created_at, id`.execute(q)
  ).rows.map(movementOf);
  const seen = new Set(rows.map((m) => m.id));
  const expenseIds = [...new Set(rows.filter((m) => m.occurredOn === date && m.sourceType === "expense").map((m) => m.sourceId ?? ""))];
  const whole = expenseIds.length
    ? (await q.selectFrom("cashMovements").selectAll().where("sourceType", "=", "expense").where("sourceId", "in", expenseIds).execute()).map(movementOf)
    : [];
  const movements = [...rows, ...whole.filter((m) => !seen.has(m.id))].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  return { closings, movements, closed };
}

export type ExpenseWithCategory = { row: Expense; categoryName: string };

/** The expenses behind these movements, with the names of their categories. */
export async function expensesBehind(q: Q, movements: readonly CashMovement[]): Promise<Map<Id, ExpenseWithCategory>> {
  const ids = [...new Set(movements.flatMap((m) => (m.sourceType === "expense" && m.sourceId ? [m.sourceId] : [])))];
  if (ids.length === 0) return new Map();
  const rows = await q.selectFrom("expenses").innerJoin("expenseCategories", "expenseCategories.id", "expenses.categoryId")
    .selectAll("expenses").select("expenseCategories.name as categoryName").where("expenses.id", "in", ids).execute();
  return new Map(rows.map((r) => [r.id, { row: expenseOf(r), categoryName: r.categoryName }]));
}

/** The figures of an open day, as its closing would freeze them now. */
export async function summaryOf(q: Q, box: Cashbox, date: IsoDate, book: Book): Promise<CashDaySummary> {
  const expenses = await expensesBehind(q, book.movements.filter((m) => m.occurredOn === date));
  return summarizeCashDay({
    date,
    currency: box.currency,
    movements: book.movements,
    closings: book.closings,
    categoryOf: (id) => {
      const e = expenses.get(id);
      return e ? { id: e.row.categoryId, name: e.categoryName } : null;
    },
  });
}
