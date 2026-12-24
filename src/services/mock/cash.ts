import type {
  Expense,
  ExpenseListItem,
  Grant,
  Id,
  IsoDate,
  PermissionAction,
  Resource,
} from "@/shared/schemas";
import type { CashRepository } from "../contracts";
import { forbidden, notFound, validation } from "@/shared/errors";
import { allows, can } from "@/shared/permissions";
import {
  accountingFigures,
  journalEntry,
  JOURNAL_KINDS,
} from "@/shared/journal";
import { periodProblem } from "@/shared/reports";
import { matchesSearch } from "@/shared/text";
import {
  correctionRefusal,
  editedAwayIds,
  mayCorrectExpense,
} from "@/shared/expenses";
import {
  cancelExpense,
  categoryOfExpense,
  categoryInUse,
  createExpense,
  createExpenseCategory,
  deleteExpenseCategory,
  setExpenseCategoryActive,
  updateExpense,
} from "@/mocks/ops/cash";
import { ledgerOfBranches, reportBranches } from "@/mocks/ops/reports";
import type { MockDb } from "@/mocks/types";
import { byText, page, type Kernel } from "./kernel";

const userName = (db: MockDb, id: Id | null) =>
  (id && db.users.find((u) => u.id === id)?.fullName) || "";

/** An expense as the list shows it. */
const expenseItem = (
  db: MockDb,
  who: { today: IsoDate; grants: readonly Grant[]; actorId: Id },
  e: Expense,
): ExpenseListItem => ({
  ...e,
  categoryName:
    db.expenseCategories.find((c) => c.id === e.categoryId)?.name ?? "",
  createdByName: userName(db, e.createdBy),
  canCorrect: mayCorrectExpense({ expense: e, ...who }),
});

/** What a list of expenses comes to, per currency, without the cancelled. */
function expenseTotals(rows: readonly Expense[]) {
  const by = new Map<string, { count: number; amountMinor: number }>();
  for (const e of rows) {
    if (e.status !== "recorded") continue;
    const t = by.get(e.currency) ?? { count: 0, amountMinor: 0 };
    by.set(e.currency, {
      count: t.count + 1,
      amountMinor: t.amountMinor + e.amountMinor,
    });
  }
  return [...by]
    .map(([currency, t]) => ({ currency, ...t }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export function mockCash(k: Kernel): CashRepository {
  /**
   * Forbidden without the permission anywhere, not found when the row is
   * outside the caller's branches (02-api §4; the server does the same).
   */
  const onBranch = (
    action: PermissionAction,
    resource: Resource,
    branchId: Id,
    what: string,
  ) => {
    k.access(action, resource);
    k.requireRow(action, resource, { branchId }, what);
  };
  const expenseOrThrow = (id: Id): Expense => {
    const e = k.db().expenses.find((x) => x.id === id);
    if (!e) throw notFound("المصروف");
    onBranch("view", "expenses", e.branchId, "المصروف");
    return e;
  };

  /** Refused with the reason, unless it is cancelled: the operation says so. */
  const requireCorrection = (e: Expense) => {
    const { user, grants } = k.actor();
    const today = k.today(e.branchId);
    if (
      e.status === "recorded" &&
      !mayCorrectExpense({ expense: e, today, grants, actorId: user.id })
    )
      throw forbidden(correctionRefusal(e, today));
  };

  return {
    listExpenses: (params) =>
      k.run(() => {
        const f = k.access("view", "expenses");
        const rows = k
          .db()
          .expenses.filter(
            (e) =>
              allows(f, { branchId: e.branchId }) &&
              (params.branchId === null || e.branchId === params.branchId) &&
              (!params.categoryId || e.categoryId === params.categoryId) &&
              (!params.from || e.date >= params.from) &&
              (!params.to || e.date <= params.to) &&
              matchesSearch(params.search ?? "", e.description),
          );
        const { user, grants } = f.actor;
        const p = page(
          rows,
          { sortBy: "date", sortDir: "desc", ...params },
          { date: byText((e) => e.date + e.createdAt) },
        );
        return {
          ...p,
          items: p.items.map((e) =>
            expenseItem(
              k.db(),
              { today: k.today(e.branchId), grants, actorId: user.id },
              e,
            ),
          ),
          totals: expenseTotals(rows),
        };
      }),

    journal: (params) =>
      k.run(() => {
        const f = k.access("view", "oversight");
        const db = k.db();
        const edited = editedAwayIds(db.cashMovements);
        const rows = db.cashMovements
          .filter(
            (m) =>
              allows(f, { branchId: m.branchId }) &&
              (params.branchId === null || m.branchId === params.branchId) &&
              (!params.type || JOURNAL_KINDS[params.type].includes(m.kind)) &&
              (!params.sourceId || m.sourceId === params.sourceId) &&
              (!params.from || m.occurredOn >= params.from) &&
              (!params.to || m.occurredOn <= params.to) &&
              !edited.has(m.id),
          )
          .map((m) => {
            const p = db.payments.find((x) => x.id === m.sourceId);
            const e = db.expenses.find((x) => x.id === m.sourceId);
            const payment = p && {
              id: p.id,
              number: p.number,
              payerName: p.receipt?.payer.fullName ?? null,
            };
            const expense = e && {
              description: e.description,
              categoryName: categoryOfExpense(db)(e.id)?.name ?? "",
            };
            const entry = journalEntry(m, {
              payment,
              expense,
              createdByName: userName(db, m.createdBy),
            });
            return {
              entry,
              words: [
                entry.number,
                payment?.number,
                payment?.payerName,
                expense?.description,
                expense?.categoryName,
              ],
            };
          })
          .filter((r) => matchesSearch(params.search ?? "", ...r.words))
          .map((r) => r.entry);
        return page(
          rows,
          { sortBy: "date", sortDir: "desc", ...params },
          { date: byText((e) => e.date + e.at) },
        );
      }),

    accountingOverview: ({ branchId, from, to }) =>
      k.run(() => {
        const f = k.access("view", "oversight");
        const why = periodProblem({ kind: "custom", from, to });
        if (why) throw validation(why);
        const db = k.db();
        const today = k.today(branchId);
        const branches = reportBranches(
          db,
          branchId,
          (id) => id !== null && allows(f, { branchId: id }),
        );
        const category = categoryOfExpense(db);
        return {
          from,
          to,
          today,
          currencies: accountingFigures({
            period: { from, to },
            today,
            currencies: branches.map((b) => b.currency).sort(),
            facts: ledgerOfBranches(db, branches).map((m) => ({
              ...m,
              category:
                m.sourceType === "expense" && m.sourceId
                  ? category(m.sourceId)
                  : null,
            })),
          }),
        };
      }),

    listExpenseCategories: () =>
      k.run(() => {
        const { grants } = k.actor();
        if (
          !can(grants, "view", "expenses") &&
          !can(grants, "view", "expense_categories")
        )
          throw forbidden();
        const db = k.db();
        return {
          categories: db.expenseCategories
            .map((c) => ({ ...c, inUse: categoryInUse(db, c.id) }))
            .sort((a, b) => a.name.localeCompare(b.name, "ar")),
          canManage: can(grants, "create", "expense_categories"),
        };
      }),

    createExpenseCategory: (input) =>
      k.run(() => {
        k.require("create", "expense_categories");
        return k.transaction(() =>
          createExpenseCategory(k.opContext(null), input),
        );
      }),

    setExpenseCategoryActive: (id, active) =>
      k.run(() => {
        k.require("update", "expense_categories");
        return k.transaction(() =>
          setExpenseCategoryActive(k.opContext(null), id, active),
        );
      }),

    deleteExpenseCategory: (id) =>
      k.run(() => {
        k.require("update", "expense_categories");
        k.transaction(() => deleteExpenseCategory(k.opContext(null), id));
      }),

    createExpense: (input, key) =>
      k.write("createExpense", key, input, () => {
        onBranch("create", "expenses", input.branchId, "الفرع");
        return k.transaction(() =>
          createExpense(k.opContext(input.branchId), input),
        );
      }),

    updateExpense: (id, input, key) =>
      k.write("updateExpense", key, { id, input }, () => {
        const e = expenseOrThrow(id);
        requireCorrection(e);
        return k.transaction(() =>
          updateExpense(k.opContext(e.branchId), id, input),
        );
      }),

    cancelExpense: (id, input, key) =>
      k.write("cancelExpense", key, { id, input }, () => {
        const e = expenseOrThrow(id);
        requireCorrection(e);
        return k.transaction(() =>
          cancelExpense(k.opContext(e.branchId), id, input),
        );
      }),

  };
}
