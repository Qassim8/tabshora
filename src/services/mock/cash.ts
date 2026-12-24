import type {
  CashDayClosing,
  CashDayEntry,
  CashMovement,
  Cashbox,
  Expense,
  ExpenseListItem,
  Grant,
  Id,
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
import { money } from "@/shared/money";
import {
  CANCEL_CLOSED_EXPENSE,
  cashDayEntry,
  cashInOut,
  closeBlocker,
  daysToClose,
  EDIT_OWN_EXPENSE_ONLY,
  editedAwayIds,
  expenseRights,
  lastClosing,
  liveClosings,
  openingOf,
} from "@/shared/cashDay";
import { addDays } from "@/shared/dates";
import {
  cancelExpense,
  cashboxOrThrow,
  categoryOfExpense,
  categoryInUse,
  closeCashDay,
  closingsOf,
  createExpense,
  createExpenseCategory,
  deleteExpenseCategory,
  expenseDayClosed,
  movementsOf,
  reopenCashDay,
  setExpenseCategoryActive,
  summaryOf,
  updateExpense,
} from "@/mocks/ops/cash";
import { ledgerOfBranches, reportBranches } from "@/mocks/ops/reports";
import type { MockDb } from "@/mocks/types";
import { byText, page, type Kernel } from "./kernel";

const userName = (db: MockDb, id: Id | null) =>
  (id && db.users.find((u) => u.id === id)?.fullName) || "";

const closingItem = (db: MockDb, c: CashDayClosing) => ({
  ...c,
  closedByName: userName(db, c.closedBy),
  reopenedByName: c.reopenedBy ? userName(db, c.reopenedBy) : null,
});

/** Who may edit / cancel this expense now (the service enforces the same). */
const rightsOf = (db: MockDb, grants: Grant[], actorId: Id, e: Expense) =>
  expenseRights({
    expense: e,
    dayClosed: expenseDayClosed(db, e),
    grants,
    actorId,
  });

function entryOf(
  db: MockDb,
  grants: Grant[],
  actorId: Id,
  m: CashMovement,
): CashDayEntry {
  const p = db.payments.find((x) => x.id === m.sourceId);
  const e = db.expenses.find((x) => x.id === m.sourceId);
  return cashDayEntry(m, {
    payment: p && {
      id: p.id,
      number: p.number,
      payerName: p.receipt?.payer.fullName ?? null,
    },
    expense: e && {
      row: e,
      categoryName:
        db.expenseCategories.find((c) => c.id === e.categoryId)?.name ?? "",
      dayClosed: expenseDayClosed(db, e),
      rights: rightsOf(db, grants, actorId, e),
    },
  });
}

/** An expense as the list shows it. */
const expenseItem = (
  db: MockDb,
  grants: Grant[],
  actorId: Id,
  e: Expense,
): ExpenseListItem => ({
  ...e,
  categoryName:
    db.expenseCategories.find((c) => c.id === e.categoryId)?.name ?? "",
  dayClosed: expenseDayClosed(db, e),
  ...rightsOf(db, grants, actorId, e),
  createdByName: userName(db, e.createdBy),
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
  /** The cashbox, after checking the caller may see its branch. */
  const visibleBox = (
    id: Id,
    action: PermissionAction = "view",
    resource: Resource = "cashboxes",
  ): Cashbox => {
    const box = cashboxOrThrow(k.db(), id);
    onBranch(action, resource, box.branchId, "الصندوق");
    return box;
  };
  const expenseOrThrow = (id: Id): Expense => {
    const e = k.db().expenses.find((x) => x.id === id);
    if (!e) throw notFound("المصروف");
    onBranch("view", "expenses", e.branchId, "المصروف");
    return e;
  };

  return {
    listCashboxes: ({ branchId }) =>
      k.run(() => {
        const f = k.access("view", "cashboxes");
        const db = k.db();
        return db.cashboxes
          .filter(
            (c) =>
              c.archivedAt === null &&
              allows(f, { branchId: c.branchId }) &&
              (branchId === null || c.branchId === branchId),
          )
          .map((c) => ({
            ...c,
            // Cash in the drawer now (what tomorrow would open on);
            // transfers never sit in it (DEC-030).
            balance: money(
              openingOf(
                addDays(k.today(c.branchId), 1),
                movementsOf(db, c.id),
                closingsOf(db, c.id),
              ),
              c.currency,
            ),
          }));
      }),

    listMovements: (params) =>
      k.run(() => {
        const box = visibleBox(params.cashboxId);
        const rows = movementsOf(k.db(), box.id).filter(
          (m) =>
            (!params.from || m.occurredOn >= params.from) &&
            (!params.to || m.occurredOn <= params.to),
        );
        return page(
          rows,
          { sortBy: "occurredOn", sortDir: "desc", ...params },
          { occurredOn: byText((m) => m.occurredOn + m.createdAt) },
        );
      }),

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
          items: p.items.map((e) => expenseItem(k.db(), grants, user.id, e)),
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
        const ids = new Set(branches.map((b) => b.id));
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
            handedOver: liveClosings(db.cashDayClosings)
              .filter((c) => ids.has(c.branchId))
              .map((c) => ({
                currency: c.currency,
                amountMinor: c.handedOverMinor,
              })),
          }),
        };
      }),

    overview: ({ branchId }) =>
      k.run(() => {
        const f = k.access("view", "cashboxes");
        const db = k.db();
        return db.cashboxes
          .filter(
            (c) =>
              c.archivedAt === null &&
              allows(f, { branchId: c.branchId }) &&
              (branchId === null || c.branchId === branchId),
          )
          .map((c) => {
            const today = k.today(c.branchId);
            const closings = closingsOf(db, c.id);
            const closedToday = liveClosings(closings).find(
              (x) => x.date === today,
            );
            const s = closedToday?.summary ?? summaryOf(db, c, today);
            const io = cashInOut(s);
            return {
              cashboxId: c.id,
              cashboxName: c.name,
              branchId: c.branchId,
              branchName:
                db.branches.find((b) => b.id === c.branchId)?.name ?? "",
              currency: c.currency,
              today,
              openingMinor: s.openingMinor,
              inMinor: io.inMinor,
              outMinor: io.outMinor,
              expectedMinor: s.expectedMinor,
              todayClosed: !!closedToday,
              pendingDays: daysToClose(today, movementsOf(db, c.id), closings),
              // Whatever the method: a transfer receipt is work done today too.
              receiptsCount: new Set(
                movementsOf(db, c.id)
                  .filter((m) => m.occurredOn === today && m.kind === "payment")
                  .map((m) => m.sourceId),
              ).size,
              expensesCount: db.expenses.filter(
                (e) =>
                  e.cashboxId === c.id &&
                  e.date === today &&
                  e.status === "recorded",
              ).length,
              hasActivity: movementsOf(db, c.id).some(
                (m) => m.occurredOn === today,
              ),
            };
          });
      }),

    getDay: ({ cashboxId, date }) =>
      k.run(() => {
        const box = visibleBox(cashboxId);
        const { user, grants } = k.actor();
        const db = k.db();
        const today = k.today(box.branchId);
        const day = date ?? today;
        const movements = movementsOf(db, box.id);
        const closings = closingsOf(db, box.id);
        const closing =
          liveClosings(closings).find((c) => c.date === day) ?? null;
        const summary = closing?.summary ?? summaryOf(db, box, day);
        const io = cashInOut(summary);
        const target = { branchId: box.branchId };
        const last = lastClosing(closings);
        // An edited expense leaves a reversal + a new movement (DEC-038):
        // the day lists only the last one, not the pairs that cancel out.
        const edited = editedAwayIds(movements);
        return {
          cashbox: {
            id: box.id,
            name: box.name,
            branchId: box.branchId,
            branchName:
              db.branches.find((b) => b.id === box.branchId)?.name ?? "",
            currency: box.currency,
          },
          date: day,
          today,
          summary,
          inMinor: io.inMinor,
          outMinor: io.outMinor,
          closing: closing ? closingItem(db, closing) : null,
          entries: movements
            .filter((m) => m.occurredOn === day)
            .filter((m) => !edited.has(m.id))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((m) => entryOf(db, grants, user.id, m)),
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
      }),

    listClosings: (params) =>
      k.run(() => {
        const box = visibleBox(params.cashboxId);
        const db = k.db();
        const rows = closingsOf(db, box.id).map((c) => closingItem(db, c));
        return page(
          rows,
          { sortBy: "date", sortDir: "desc", ...params },
          { date: byText((c) => c.date + c.closedAt) },
        );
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
        const box = visibleBox(input.cashboxId, "create", "expenses");
        return k.transaction(() =>
          createExpense(k.opContext(box.branchId), input),
        );
      }),

    updateExpense: (id, input, key) =>
      k.write("updateExpense", key, { id, input }, () => {
        const e = expenseOrThrow(id);
        const { user, grants } = k.actor();
        if (!rightsOf(k.db(), grants, user.id, e).canEdit) {
          k.require("update", "expenses", { branchId: e.branchId });
          // A closed day or a cancelled expense: the operation says why.
          if (e.status === "recorded" && !expenseDayClosed(k.db(), e))
            throw forbidden(EDIT_OWN_EXPENSE_ONLY);
        }
        return k.transaction(() =>
          updateExpense(k.opContext(e.branchId), id, input),
        );
      }),

    cancelExpense: (id, input, key) =>
      k.write("cancelExpense", key, { id, input }, () => {
        const e = expenseOrThrow(id);
        const { user, grants } = k.actor();
        if (
          e.status === "recorded" &&
          !rightsOf(k.db(), grants, user.id, e).canCancel
        )
          throw forbidden(
            expenseDayClosed(k.db(), e) ? CANCEL_CLOSED_EXPENSE : undefined,
          );
        return k.transaction(() =>
          cancelExpense(k.opContext(e.branchId), id, input),
        );
      }),

    closeDay: (input, key) =>
      k.write("closeDay", key, input, () => {
        const box = visibleBox(input.cashboxId, "close");
        return k.transaction(() =>
          closeCashDay(k.opContext(box.branchId), input),
        );
      }),

    reopenDay: (closingId, input, key) =>
      k.write("reopenDay", key, { closingId, input }, () => {
        const c = k.db().cashDayClosings.find((x) => x.id === closingId);
        if (!c) throw notFound("إقفال اليوم");
        onBranch("close", "cashboxes", c.branchId, "إقفال اليوم");
        return k.transaction(() =>
          reopenCashDay(k.opContext(c.branchId), closingId, input),
        );
      }),
  };
}
