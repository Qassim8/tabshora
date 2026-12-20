import type {
  CashDayClosing,
  CashDayEntry,
  CashMovement,
  Cashbox,
  Expense,
  Grant,
  Id,
} from "@/shared/schemas";
import type { CashRepository } from "../contracts";
import { forbidden, notFound } from "@/shared/errors";
import { allows, can } from "@/shared/permissions";
import { matchesSearch } from "@/shared/text";
import { money } from "@/shared/money";
import {
  cashInOut,
  closeBlocker,
  daysToClose,
  lastClosing,
  liveClosings,
  openingOf,
} from "@/shared/cashDay";
import { addDays } from "@/shared/dates";
import { paymentMethodLabels } from "@/shared/labels";
import {
  cancelExpense,
  cashboxOrThrow,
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
import type { MockDb } from "@/mocks/types";
import { byText, page, type Kernel } from "./kernel";

const signed = (m: CashMovement) =>
  m.direction === "in" ? m.amountMinor : -m.amountMinor;

const userName = (db: MockDb, id: Id | null) =>
  (id && db.users.find((u) => u.id === id)?.fullName) || "";

const closingItem = (db: MockDb, c: CashDayClosing) => ({
  ...c,
  closedByName: userName(db, c.closedBy),
  reopenedByName: c.reopenedBy ? userName(db, c.reopenedBy) : null,
});

/** Who may edit / cancel this expense now (the service enforces the same). */
function expenseRights(db: MockDb, grants: Grant[], actorId: Id, e: Expense) {
  const target = { branchId: e.branchId };
  if (e.status !== "recorded") return { canEdit: false, canCancel: false };
  const closed = expenseDayClosed(db, e);
  const anyone = can(grants, "cancel", "expenses", target);
  const own =
    e.createdBy === actorId && can(grants, "update", "expenses", target);
  return {
    canEdit: !closed && (own || anyone),
    canCancel: closed ? anyone : own || anyone,
  };
}

/** A line of the day in plain words; no «حركة» or «قيد» (DEC-028). */
function entryOf(
  db: MockDb,
  grants: Grant[],
  actorId: Id,
  m: CashMovement,
): CashDayEntry {
  const base = {
    id: m.id,
    at: m.createdAt,
    kind: m.kind,
    direction: m.direction,
    method: m.method,
    amountMinor: signed(m),
    paymentId: null,
    expense: null,
  };
  if (m.sourceType === "payment") {
    const p = db.payments.find((x) => x.id === m.sourceId);
    const no = p?.number ?? "";
    const payer = p?.receipt?.payer.fullName ?? null;
    const title =
      m.kind === "payment_reversal"
        ? `إلغاء الإيصال ${no}`
        : m.kind === "refund"
          ? `استرداد من الإيصال ${no}`
          : `إيصال ${no}`;
    return { ...base, title, detail: payer, paymentId: p?.id ?? null };
  }
  if (m.sourceType === "expense") {
    const e = db.expenses.find((x) => x.id === m.sourceId);
    if (e) {
      const categoryName =
        db.expenseCategories.find((c) => c.id === e.categoryId)?.name ?? "";
      return {
        ...base,
        title:
          m.kind === "expense_reversal"
            ? `إلغاء مصروف: ${categoryName}`
            : `مصروف: ${categoryName}`,
        detail: e.description,
        expense: {
          ...e,
          categoryName,
          dayClosed: expenseDayClosed(db, e),
          ...(m.kind === "expense"
            ? expenseRights(db, grants, actorId, e)
            : { canEdit: false, canCancel: false }),
        },
      };
    }
  }
  return {
    ...base,
    title: paymentMethodLabels[m.method],
    detail: null,
  };
}

export function mockCash(k: Kernel): CashRepository {
  /** The cashbox, after checking the caller may see its branch. */
  const visibleBox = (id: Id): Cashbox => {
    const box = cashboxOrThrow(k.db(), id);
    k.require("view", "cashboxes", { branchId: box.branchId });
    return box;
  };
  const expenseOrThrow = (id: Id): Expense => {
    const e = k.db().expenses.find((x) => x.id === id);
    if (!e) throw notFound("المصروف");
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
        return page(
          rows,
          { sortBy: "date", sortDir: "desc", ...params },
          { date: byText((e) => e.date) },
        );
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
        // the day lists only the live one, not the pair that cancels out.
        const hiddenByEdit = new Set<Id>();
        for (const m of movements) {
          if (m.kind !== "expense_reversal" || !m.reversesMovementId) continue;
          const e = db.expenses.find((x) => x.id === m.sourceId);
          if (e?.status === "recorded") {
            hiddenByEdit.add(m.id);
            hiddenByEdit.add(m.reversesMovementId);
          }
        }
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
            .filter((m) => !hiddenByEdit.has(m.id))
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

    createExpense: (input) =>
      k.run(() => {
        const box = cashboxOrThrow(k.db(), input.cashboxId);
        k.require("create", "expenses", { branchId: box.branchId });
        return k.transaction(() =>
          createExpense(k.opContext(box.branchId), input),
        );
      }),

    updateExpense: (id, input) =>
      k.run(() => {
        const e = expenseOrThrow(id);
        const { user, grants } = k.actor();
        if (!expenseRights(k.db(), grants, user.id, e).canEdit) {
          k.require("update", "expenses", { branchId: e.branchId });
          // A closed day or a cancelled expense: the operation says why.
          if (e.status === "recorded" && !expenseDayClosed(k.db(), e))
            throw forbidden("يعدّل المصروفَ من سجّله، أو المحاسب");
        }
        return k.transaction(() =>
          updateExpense(k.opContext(e.branchId), id, input),
        );
      }),

    cancelExpense: (id, input) =>
      k.run(() => {
        const e = expenseOrThrow(id);
        const { user, grants } = k.actor();
        if (
          e.status === "recorded" &&
          !expenseRights(k.db(), grants, user.id, e).canCancel
        )
          throw forbidden(
            expenseDayClosed(k.db(), e)
              ? "أُقفل يوم هذا المصروف؛ يلغيه المحاسب أو المالك"
              : undefined,
          );
        return k.transaction(() =>
          cancelExpense(k.opContext(e.branchId), id, input),
        );
      }),

    closeDay: (input) =>
      k.run(() => {
        const box = cashboxOrThrow(k.db(), input.cashboxId);
        k.require("close", "cashboxes", { branchId: box.branchId });
        return k.transaction(() =>
          closeCashDay(k.opContext(box.branchId), input),
        );
      }),

    reopenDay: (closingId, input) =>
      k.run(() => {
        const c = k.db().cashDayClosings.find((x) => x.id === closingId);
        if (!c) throw notFound("إقفال اليوم");
        k.require("close", "cashboxes", { branchId: c.branchId });
        return k.transaction(() =>
          reopenCashDay(k.opContext(c.branchId), closingId, input),
        );
      }),
  };
}
