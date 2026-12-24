/**
 * The expenses and their categories (docs/server/02-api.md §7.9). Reads that
 * compute figures run in one snapshot (04-transactions §0.1).
 */
import { sql, type Expression, type SqlBool } from "kysely";
import { mayCorrectExpense } from "@/shared/expenses";
import { forbidden } from "@/shared/errors";
import { can } from "@/shared/permissions";
import type { ExpenseCategoryList, ExpenseListResult, Id, IsoDate } from "@/shared/schemas";
import { normalizeArabic } from "@/shared/text";
import type { Tx } from "../../db";
import { listAccess, scopeCondition } from "../access";
import { readPage, type PageSpec } from "../paging";
import type { Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { categoryOf, expenseOf } from "./common";

export const snapshot = <T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> =>
  ctx.db.transaction().setIsolationLevel("repeatable read").setAccessMode("read only").execute(fn);

export type Raw = Record<string, unknown>;

/** Newest first unless the request says otherwise. */
export const pageOf = (raw: Raw, spec: PageSpec) => readPage({ ...raw, sortDir: raw.sortDir ?? "desc" }, spec);

export const whole = (conditions: Expression<SqlBool>[]) =>
  conditions.length ? sql<SqlBool>`${sql.join(conditions, sql` and `)}` : sql<SqlBool>`true`;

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
      ])
      .where(where)
      .orderBy("date", p.sortDir).orderBy("createdAt", p.sortDir).orderBy("id")
      .limit(p.pageSize).offset((p.page - 1) * p.pageSize).execute();
    const todays = new Map<Id, IsoDate>();
    for (const id of new Set(rows.map((r) => r.branchId))) todays.set(id, await todayFor(tx, ctx.now, id));
    return {
      items: rows.map((r) => {
        const expense = expenseOf(r);
        return {
          ...expense,
          categoryName: r.categoryName,
          createdByName: r.createdByName,
          canCorrect: mayCorrectExpense({ expense, today: todays.get(r.branchId) ?? "", grants, actorId: userId }),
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
