/**
 * The cash screens (docs/server/02-api.md §7.9): the cashboxes and what is in
 * them, one day of a cashbox, its closings, the ledger, and the expenses.
 * Reads that compute figures run in one snapshot (04-transactions §0.1).
 */
import { sql, type Expression, type SqlBool } from "kysely";
import {
  cashDayEntry,
  cashInOut,
  closeBlocker,
  daysToClose,
  editedAwayIds,
  expenseRights,
  isCashDayLocked,
  lastClosing,
  openingOf,
} from "@/shared/cashDay";
import { addDays } from "@/shared/dates";
import { forbidden } from "@/shared/errors";
import { money } from "@/shared/money";
import { can } from "@/shared/permissions";
import type {
  CashDayClosingItem,
  CashDayView,
  CashMovement,
  CashOverviewItem,
  CashboxWithBalance,
  ExpenseCategoryList,
  ExpenseListResult,
  Id,
  IsoDate,
  Paginated,
} from "@/shared/schemas";
import { normalizeArabic } from "@/shared/text";
import type { Tx } from "../../db";
import { listAccess, scopeCondition } from "../access";
import { readPage, type PageSpec } from "../paging";
import type { Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { boxAt, boxOf, bookOf, categoryOf, closingOf, expenseOf, expensesBehind, movementOf, onBranch, summaryOf, type Q } from "./common";

export const snapshot = <T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> =>
  ctx.db.transaction().setIsolationLevel("repeatable read").setAccessMode("read only").execute(fn);

/** The active cashboxes the caller sees, with their branch's name. */
const visibleBoxes = (q: Q, ctx: Ctx, branchId: Id | null) => {
  const f = listAccess(ctx.actor, "view", "cashboxes");
  let rows = q.selectFrom("cashboxes").innerJoin("branches", "branches.id", "cashboxes.branchId")
    .selectAll("cashboxes").select("branches.name as branchName")
    .where("cashboxes.archivedAt", "is", null)
    .where(scopeCondition(f, { branch: "cashboxes.branch_id" }));
  if (branchId !== null) rows = rows.where("cashboxes.branchId", "=", branchId);
  return rows.orderBy("cashboxes.createdAt").orderBy("cashboxes.id").execute();
};

/** `GET /cashboxes`: each with the cash in its drawer now (what tomorrow opens on). */
export function listCashboxes(ctx: Ctx, p: { branchId: Id | null }): Promise<CashboxWithBalance[]> {
  return snapshot(ctx, async (tx) => {
    const out: CashboxWithBalance[] = [];
    for (const r of await visibleBoxes(tx, ctx, p.branchId)) {
      const tomorrow = addDays(await todayFor(tx, ctx.now, r.branchId), 1);
      const book = await bookOf(tx, r.id, tomorrow);
      const box = boxOf(r);
      out.push({ ...box, balance: money(openingOf(tomorrow, book.movements, book.closings), box.currency) });
    }
    return out;
  });
}

/** `GET /cash/overview`: each cashbox today and the days still to close. */
export function overview(ctx: Ctx, p: { branchId: Id | null }): Promise<CashOverviewItem[]> {
  return snapshot(ctx, async (tx) => {
    const out: CashOverviewItem[] = [];
    for (const r of await visibleBoxes(tx, ctx, p.branchId)) {
      const box = boxOf(r);
      const today = await todayFor(tx, ctx.now, box.branchId);
      const book = await bookOf(tx, box.id, today);
      const s = await figuresOf(tx, box, today, book);
      const io = cashInOut(s);
      const ofToday = book.movements.filter((m) => m.occurredOn === today);
      const spent = await tx.selectFrom("expenses").select(sql<string>`count(*)`.as("n"))
        .where("cashboxId", "=", box.id).where("branchId", "=", box.branchId)
        .where(sql<boolean>`date = ${today}::date`).where("status", "=", "recorded").executeTakeFirstOrThrow();
      out.push({
        cashboxId: box.id,
        cashboxName: box.name,
        branchId: box.branchId,
        branchName: r.branchName,
        currency: box.currency,
        today,
        openingMinor: s.openingMinor,
        inMinor: io.inMinor,
        outMinor: io.outMinor,
        expectedMinor: s.expectedMinor,
        todayClosed: book.closed !== null,
        pendingDays: daysToClose(today, book.movements, book.closings),
        // Whatever the method: a transfer receipt is work done today too.
        receiptsCount: new Set(ofToday.filter((m) => m.kind === "payment").map((m) => m.sourceId)).size,
        expensesCount: Number(spent.n),
        hasActivity: ofToday.length > 0,
      });
    }
    return out;
  });
}

/** The day's figures: frozen by its closing, or computed now. */
async function figuresOf(tx: Tx, box: Parameters<typeof summaryOf>[1], date: IsoDate, book: Awaited<ReturnType<typeof bookOf>>) {
  if (!book.closed) return summaryOf(tx, box, date, book);
  const row = await tx.selectFrom("cashDayClosings").selectAll().where("id", "=", book.closed.id).executeTakeFirstOrThrow();
  return closingOf(row).summary;
}

/** `GET /cashboxes/:id/day`. */
export function getDay(ctx: Ctx, cashboxId: Id, date?: IsoDate): Promise<CashDayView> {
  return snapshot(ctx, async (tx) => {
    const box = await visibleBox(tx, ctx, cashboxId);
    const today = await todayFor(tx, ctx.now, box.branchId);
    const day = date ?? today;
    const book = await bookOf(tx, box.id, day);
    const { movements, closings } = book;
    const summary = await figuresOf(tx, box, day, book);
    const io = cashInOut(summary);
    const branch = await tx.selectFrom("branches").select("name").where("id", "=", box.branchId).executeTakeFirstOrThrow();
    const closing = book.closed ? (await closingItems(tx).where("c.id", "=", book.closed.id).execute()).map(itemOf)[0] : undefined;

    const edited = editedAwayIds(movements);
    const lines = movements.filter((m) => m.occurredOn === day && !edited.has(m.id));
    const expenses = await expensesBehind(tx, lines);
    const payments = await paymentsBehind(tx, lines);
    const { grants, userId } = ctx.actor;
    const target = { branchId: box.branchId };
    const last = lastClosing(closings);
    return {
      cashbox: { id: box.id, name: box.name, branchId: box.branchId, branchName: branch.name, currency: box.currency },
      date: day,
      today,
      summary,
      inMinor: io.inMinor,
      outMinor: io.outMinor,
      closing: closing ?? null,
      entries: lines
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((m) => {
          const e = expenses.get(m.sourceId ?? "");
          const dayClosed = e !== undefined && isCashDayLocked(e.row.date, closings);
          return cashDayEntry(m, {
            payment: payments.get(m.sourceId ?? ""),
            expense: e && { ...e, dayClosed, rights: expenseRights({ expense: e.row, dayClosed, grants, actorId: userId }) },
          });
        }),
      pendingDays: daysToClose(today, movements, closings),
      closeBlocker: closeBlocker({ date: day, today, movements, closings }),
      lastClosing: last ? { id: last.id, date: last.date } : null,
      can: {
        addExpense: can(grants, "create", "expenses", target),
        close: can(grants, "close", "cashboxes", target),
        cancelAfterClosing: can(grants, "cancel", "expenses", target),
        manageCategories: can(grants, "create", "expense_categories"),
      },
    };
  });
}

async function visibleBox(q: Q, ctx: Ctx, id: Id) {
  const box = await boxAt(q, id);
  onBranch(ctx, "view", "cashboxes", box.branchId, "الصندوق");
  return box;
}

/** The number of each receipt and the payer printed on it. */
async function paymentsBehind(tx: Tx, movements: readonly CashMovement[]) {
  const ids = [...new Set(movements.flatMap((m) => (m.sourceType === "payment" && m.sourceId ? [m.sourceId] : [])))];
  if (ids.length === 0) return new Map<Id, { id: Id; number: string | null; payerName: string | null }>();
  const rows = await tx.selectFrom("payments")
    .select(["id", "number", sql<string | null>`receipt #>> '{payer,fullName}'`.as("payerName")]).where("id", "in", ids).execute();
  return new Map(rows.map((r) => [r.id, r]));
}

/* ---------- lists ---------- */

const closingItems = (q: Q) =>
  q.selectFrom("cashDayClosings as c")
    .innerJoin("users as closer", "closer.id", "c.closedBy")
    .leftJoin("users as opener", "opener.id", "c.reopenedBy")
    .selectAll("c").select(["closer.fullName as closedByName", "opener.fullName as reopenedByName"]);
type ClosingItemRow = Awaited<ReturnType<ReturnType<typeof closingItems>["execute"]>>[number];
const itemOf = (r: ClosingItemRow): CashDayClosingItem => ({ ...closingOf(r), closedByName: r.closedByName, reopenedByName: r.reopenedByName });

export type Raw = Record<string, unknown>;

/** Newest first unless the request says otherwise. */
export const pageOf = (raw: Raw, spec: PageSpec) => readPage({ ...raw, sortDir: raw.sortDir ?? "desc" }, spec);

export const whole = (conditions: Expression<SqlBool>[]) =>
  conditions.length ? sql<SqlBool>`${sql.join(conditions, sql` and `)}` : sql<SqlBool>`true`;

/** `GET /cashboxes/:id/closings`: reopened rows included, they are the log of reopening. */
export async function listClosings(ctx: Ctx, cashboxId: Id, raw: Raw): Promise<Paginated<CashDayClosingItem>> {
  const box = await visibleBox(ctx.db, ctx, cashboxId);
  const p = pageOf(raw, { sorts: { date: "c.date" }, defaultSort: "date", idColumn: "c.id" });
  const total = await ctx.db.selectFrom("cashDayClosings").select(sql<string>`count(*)`.as("n")).where("cashboxId", "=", box.id).executeTakeFirstOrThrow();
  const rows = await closingItems(ctx.db).where("c.cashboxId", "=", box.id)
    .orderBy("c.date", p.sortDir).orderBy("c.closedAt", p.sortDir).orderBy("c.id")
    .limit(p.pageSize).offset((p.page - 1) * p.pageSize).execute();
  return { items: rows.map(itemOf), total: Number(total.n), page: p.page, pageSize: p.pageSize };
}

/** `GET /cashboxes/:id/movements`. */
export async function listMovements(ctx: Ctx, cashboxId: Id, raw: Raw & { from?: IsoDate; to?: IsoDate }): Promise<Paginated<CashMovement>> {
  const box = await visibleBox(ctx.db, ctx, cashboxId);
  const p = pageOf(raw, { sorts: { occurredOn: "occurred_on" }, defaultSort: "occurredOn", idColumn: "id" });
  const where = whole([
    sql<SqlBool>`cashbox_id = ${box.id}`,
    ...(raw.from ? [sql<SqlBool>`occurred_on >= ${raw.from}::date`] : []),
    ...(raw.to ? [sql<SqlBool>`occurred_on <= ${raw.to}::date`] : []),
  ]);
  const total = await ctx.db.selectFrom("cashMovements").select(sql<string>`count(*)`.as("n")).where(where).executeTakeFirstOrThrow();
  const rows = await ctx.db.selectFrom("cashMovements").selectAll().where(where)
    .orderBy("occurredOn", p.sortDir).orderBy("createdAt", p.sortDir).orderBy("id")
    .limit(p.pageSize).offset((p.page - 1) * p.pageSize).execute();
  return { items: rows.map(movementOf), total: Number(total.n), page: p.page, pageSize: p.pageSize };
}

export type ExpenseListQuery = Raw & { branchId: Id | null; categoryId?: Id; from?: IsoDate; to?: IsoDate };

/** `GET /expenses`. */
export async function listExpenses(ctx: Ctx, raw: ExpenseListQuery): Promise<ExpenseListResult> {
  const f = listAccess(ctx.actor, "view", "expenses");
  const p = pageOf(raw, { sorts: { date: "date" }, defaultSort: "date", idColumn: "id" });
  const words = normalizeArabic(p.search ?? "");
  const where = whole([
    scopeCondition(f, { branch: "branch_id" }),
    ...(raw.branchId ? [sql<SqlBool>`branch_id = ${raw.branchId}`] : []),
    ...(raw.categoryId ? [sql<SqlBool>`category_id = ${raw.categoryId}`] : []),
    ...(raw.from ? [sql<SqlBool>`date >= ${raw.from}::date`] : []),
    ...(raw.to ? [sql<SqlBool>`date <= ${raw.to}::date`] : []),
    ...(words ? [sql<SqlBool>`position(${words} in arabic_norm(description)) > 0`] : []),
  ]);
  const { grants, userId } = ctx.actor;
  return snapshot(ctx, async (tx) => {
    const sums = await tx.selectFrom("expenses")
      .select(["currency", sql<string>`count(*)`.as("n"), sql<string>`count(*) filter (where status = 'recorded')`.as("live"),
        sql<string>`coalesce(sum(amount_minor) filter (where status = 'recorded'), 0)`.as("spent")])
      .where(where).groupBy("currency").orderBy("currency").execute();
    // The page first, then its names: the filters above are on expenses alone.
    const rows = await tx.selectFrom("expenses").selectAll()
      .select([
        sql<string>`(select c.name from expense_categories c where c.id = expenses.category_id)`.as("categoryName"),
        sql<string>`(select u.full_name from users u where u.id = expenses.created_by)`.as("createdByName"),
        // Closed, or before the last closed day: what isCashDayLocked says.
        sql<boolean>`exists (select 1 from cash_day_closings d where d.cashbox_id = expenses.cashbox_id
          and d.reopened_at is null and d.date >= expenses.date)`.as("dayClosed"),
      ])
      .where(where)
      .orderBy("date", p.sortDir).orderBy("createdAt", p.sortDir).orderBy("id")
      .limit(p.pageSize).offset((p.page - 1) * p.pageSize).execute();
    return {
      items: rows.map((r) => {
        const expense = expenseOf(r);
        return {
          ...expense,
          categoryName: r.categoryName,
          createdByName: r.createdByName,
          dayClosed: r.dayClosed,
          ...expenseRights({ expense, dayClosed: r.dayClosed, grants, actorId: userId }),
        };
      }),
      total: sums.reduce((n, s) => n + Number(s.n), 0),
      page: p.page,
      pageSize: p.pageSize,
      totals: sums.filter((s) => Number(s.live) > 0)
        .map((s) => ({ currency: s.currency.trim(), count: Number(s.live), amountMinor: Number(s.spent) })),
    };
  });
}

/** `GET /expense-categories`: school-wide; the used ones can only be switched off. */
export async function listExpenseCategories(ctx: Ctx): Promise<ExpenseCategoryList> {
  const { grants } = ctx.actor;
  if (!can(grants, "view", "expenses") && !can(grants, "view", "expense_categories")) throw forbidden();
  const rows = await ctx.db.selectFrom("expenseCategories").selectAll()
    .select(sql<boolean>`exists (select 1 from expenses e where e.category_id = expense_categories.id)`.as("inUse")).execute();
  return {
    categories: rows.map((r) => ({ ...categoryOf(r), inUse: r.inUse })).sort((a, b) => a.name.localeCompare(b.name, "ar")),
    canManage: can(grants, "create", "expense_categories"),
  };
}
