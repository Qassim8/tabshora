import {
  CancelExpenseInput,
  CloseCashDayInput,
  CreateExpenseInput,
  ExpenseCategoryInput,
  ReopenCashDayInput,
  UpdateExpenseInput,
  type CashDayClosing,
  type CashMovement,
  type Cashbox,
  type Expense,
  type ExpenseCategory,
  type Id,
  type IsoDate,
  type Payment,
} from "@/shared/schemas";
import {
  cashDateBlocker,
  closeBlocker,
  closingFigures,
  isCashDayLocked,
  reopenBlocker,
  sameCategoryName,
  summarizeCashDay,
  type CategoryRef,
} from "@/shared/cashDay";
import { conflict, notFound, validation } from "@/shared/errors";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";

/* ---------- reads ---------- */

export const movementsOf = (db: MockDb, cashboxId: Id): CashMovement[] =>
  db.cashMovements.filter((m) => m.cashboxId === cashboxId);

export const closingsOf = (db: MockDb, cashboxId: Id): CashDayClosing[] =>
  db.cashDayClosings.filter((c) => c.cashboxId === cashboxId);

export function cashboxOrThrow(db: MockDb, id: Id): Cashbox {
  const box = db.cashboxes.find((c) => c.id === id);
  if (!box || box.archivedAt) throw notFound("الصندوق");
  return box;
}

/** The category of an expense, by the expense's id (statement lines). */
export const categoryOfExpense =
  (db: MockDb) =>
  (expenseId: Id): CategoryRef | null => {
    const e = db.expenses.find((x) => x.id === expenseId);
    const c = e && db.expenseCategories.find((x) => x.id === e.categoryId);
    return c ? { id: c.id, name: c.name } : null;
  };

/** The expense's day is closed: no edit, and cancelling goes to today. */
export const expenseDayClosed = (db: MockDb, e: Expense): boolean =>
  isCashDayLocked(e.date, closingsOf(db, e.cashboxId));

/**
 * The receipt's own cash day is closed (or lies before the last closed day).
 * Cancelling it then moves the current day's expected cash, so it needs
 * payments:cancel_closed, not just payments:cancel.
 */
export const paymentDayClosed = (db: MockDb, p: Payment): boolean =>
  p.status === "approved" &&
  isCashDayLocked(p.receivedOn, closingsOf(db, p.cashboxId));

/** Throws the user-facing reason when cash cannot be dated `date`. */
export function assertCashDateOpen(
  ctx: OpContext,
  cashboxId: Id,
  date: IsoDate,
) {
  const why = cashDateBlocker(date, ctx.today, closingsOf(ctx.db, cashboxId));
  if (why) throw validation(why);
}

export function summaryOf(db: MockDb, box: Cashbox, date: IsoDate) {
  return summarizeCashDay({
    date,
    currency: box.currency,
    movements: movementsOf(db, box.id),
    closings: closingsOf(db, box.id),
    categoryOf: categoryOfExpense(db),
  });
}

/* ---------- expenses ---------- */

/** The input as its schema gives it, or validation with the first message. */
export function parse<T>(
  schema: {
    safeParse: (
      v: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: { message: string }[] } };
  },
  raw: unknown,
): T {
  const r = schema.safeParse(raw);
  if (!r.success)
    throw validation(
      r.error.issues[0]?.message ?? "راجع البيانات",
      r.error.issues,
    );
  return r.data;
}

function activeCategory(db: MockDb, id: Id, current?: Id): ExpenseCategory {
  const c = db.expenseCategories.find((x) => x.id === id);
  if (!c) throw validation("اختر تصنيف المصروف");
  if (c.archivedAt && c.id !== current)
    throw validation("هذا التصنيف معطَّل؛ اختر تصنيفاً آخر");
  return c;
}

function expenseOrThrow(db: MockDb, id: Id): Expense {
  const e = db.expenses.find((x) => x.id === id);
  if (!e) throw notFound("المصروف");
  return e;
}

/**
 * Records an expense. Cash leaves the drawer (a movement out, method cash);
 * «تحويل/بنك» is written with its method and is never counted (DEC-030).
 * Dated today or an earlier day that is still open.
 */
export function createExpense(
  ctx: OpContext,
  raw: CreateExpenseInput,
): Expense {
  const input = parse(CreateExpenseInput, raw);
  const { db } = ctx;
  const box = cashboxOrThrow(db, input.cashboxId);
  activeCategory(db, input.categoryId);
  if (input.date > ctx.today)
    throw validation("لا يُسجَّل مصروف بتاريخ بعد اليوم");
  if (input.method === "cash") assertCashDateOpen(ctx, box.id, input.date);

  const expense: Expense = {
    id: ctx.newId(),
    branchId: box.branchId,
    cashboxId: box.id,
    categoryId: input.categoryId,
    date: input.date,
    amountMinor: input.amountMinor,
    currency: box.currency,
    method: input.method,
    description: input.description,
    status: "recorded",
    cancelReason: null,
    cancelledBy: null,
    cancelledAt: null,
    cancelledOn: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.expenses.push(expense);
  db.cashMovements.push({
    id: ctx.newId(),
    cashboxId: box.id,
    branchId: box.branchId,
    direction: "out",
    kind: "expense",
    method: input.method,
    amountMinor: input.amountMinor,
    currency: box.currency,
    sourceType: "expense",
    sourceId: expense.id,
    occurredOn: input.date,
    reversesMovementId: null,
    createdBy: ctx.actorId,
    createdAt: ctx.now,
  });
  writeAudit(ctx, {
    action: "expense.create",
    entityType: "expense",
    entityId: expense.id,
    branchId: box.branchId,
    after: expense,
  });
  return expense;
}

/**
 * The live movement of an expense: its last `expense` movement that no
 * reversal points at (an edit reverses the old one and writes a new one).
 */
export const liveMovementOf = (db: MockDb, expenseId: Id) => {
  const reversed = new Set(
    db.cashMovements
      .filter((m) => m.reversesMovementId !== null)
      .map((m) => m.reversesMovementId),
  );
  return db.cashMovements
    .filter(
      (m) =>
        m.sourceType === "expense" &&
        m.sourceId === expenseId &&
        m.kind === "expense" &&
        !reversed.has(m.id),
    )
    .at(-1);
};

/**
 * Edits an expense while its day is open (DEC-038: movements are append-only,
 * so an edit reverses the live movement on its old day and writes a new one
 * with the new values, and the expense row is updated). A closed day's
 * expense is cancelled instead.
 */
export function updateExpense(
  ctx: OpContext,
  id: Id,
  raw: UpdateExpenseInput,
): Expense {
  const input = parse(UpdateExpenseInput, raw);
  const { db } = ctx;
  const expense = expenseOrThrow(db, id);
  if (expense.status !== "recorded") throw conflict("المصروف ملغى؛ لا يُعدَّل");
  if (expenseDayClosed(db, expense))
    throw conflict(
      "أُقفل يوم هذا المصروف فلا يُعدَّل؛ يلغيه المحاسب ثم يُسجَّل من جديد",
    );
  activeCategory(db, input.categoryId, expense.categoryId);
  if (input.date > ctx.today)
    throw validation("لا يُسجَّل مصروف بتاريخ بعد اليوم");
  if (input.method === "cash")
    assertCashDateOpen(ctx, expense.cashboxId, input.date);

  const before = { ...expense };
  const live = liveMovementOf(db, expense.id);
  if (live)
    db.cashMovements.push({
      ...live,
      id: ctx.newId(),
      direction: "in",
      kind: "expense_reversal",
      reversesMovementId: live.id,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
    });
  Object.assign(expense, {
    categoryId: input.categoryId,
    date: input.date,
    amountMinor: input.amountMinor,
    method: input.method,
    description: input.description,
    updatedAt: ctx.now,
  });
  db.cashMovements.push({
    id: ctx.newId(),
    cashboxId: expense.cashboxId,
    branchId: expense.branchId,
    direction: "out",
    kind: "expense",
    method: expense.method,
    amountMinor: expense.amountMinor,
    currency: expense.currency,
    sourceType: "expense",
    sourceId: expense.id,
    occurredOn: expense.date,
    reversesMovementId: null,
    createdBy: ctx.actorId,
    createdAt: ctx.now,
  });
  writeAudit(ctx, {
    action: "expense.update",
    entityType: "expense",
    entityId: expense.id,
    branchId: expense.branchId,
    before,
    after: expense,
  });
  return expense;
}

/**
 * Cancels without deleting: a reversing movement on the expense's own day
 * while it is open, or on today (the current open day) once that day is
 * closed, so a closed day's figures never change (DEC-023, DEC-030).
 */
export function cancelExpense(
  ctx: OpContext,
  id: Id,
  raw: CancelExpenseInput,
): Expense {
  const { reason } = parse(CancelExpenseInput, raw);
  const { db } = ctx;
  const expense = expenseOrThrow(db, id);
  if (expense.status === "cancelled") throw conflict("المصروف ملغى من قبل");
  const afterClosing = expenseDayClosed(db, expense);
  const on = afterClosing ? ctx.today : expense.date;
  if (expense.method === "cash") assertCashDateOpen(ctx, expense.cashboxId, on);

  const m = liveMovementOf(db, expense.id);
  if (m)
    db.cashMovements.push({
      ...m,
      id: ctx.newId(),
      direction: "in",
      kind: "expense_reversal",
      occurredOn: on,
      reversesMovementId: m.id,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
    });
  const before = { ...expense };
  Object.assign(expense, {
    status: "cancelled",
    cancelReason: reason,
    cancelledBy: ctx.actorId,
    cancelledAt: ctx.now,
    cancelledOn: on,
    updatedAt: ctx.now,
  });
  writeAudit(ctx, {
    action: afterClosing ? "expense.cancel_after_closing" : "expense.cancel",
    entityType: "expense",
    entityId: expense.id,
    branchId: expense.branchId,
    before,
    after: expense,
    reason,
  });
  return expense;
}

/* ---------- categories (school-wide) ---------- */

export function createExpenseCategory(
  ctx: OpContext,
  raw: ExpenseCategoryInput,
): ExpenseCategory {
  const { name } = parse(ExpenseCategoryInput, raw);
  const { db } = ctx;
  if (db.expenseCategories.some((c) => sameCategoryName(c.name, name)))
    throw conflict("يوجد تصنيف بهذا الاسم");
  const c: ExpenseCategory = {
    id: ctx.newId(),
    name,
    archivedAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.expenseCategories.push(c);
  writeAudit(ctx, {
    action: "expense_category.create",
    entityType: "expense_category",
    entityId: c.id,
    branchId: null,
    after: c,
  });
  return c;
}

export const categoryInUse = (db: MockDb, id: Id) =>
  db.expenses.some((e) => e.categoryId === id);

/** A used category is switched off (kept for its expenses), never deleted. */
export function setExpenseCategoryActive(
  ctx: OpContext,
  id: Id,
  active: boolean,
): ExpenseCategory {
  const c = ctx.db.expenseCategories.find((x) => x.id === id);
  if (!c) throw notFound("التصنيف");
  const before = { ...c };
  c.archivedAt = active ? null : ctx.now;
  c.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: active ? "expense_category.enable" : "expense_category.disable",
    entityType: "expense_category",
    entityId: c.id,
    branchId: null,
    before,
    after: c,
  });
  return c;
}

/** Only a category no expense ever used; a used one is disabled instead. */
export function deleteExpenseCategory(ctx: OpContext, id: Id): void {
  const { db } = ctx;
  const i = db.expenseCategories.findIndex((x) => x.id === id);
  if (i < 0) throw notFound("التصنيف");
  if (categoryInUse(db, id))
    throw conflict("هذا التصنيف مستخدم في مصروفات؛ عطّله بدل حذفه");
  const [c] = db.expenseCategories.splice(i, 1);
  writeAudit(ctx, {
    action: "expense_category.delete",
    entityType: "expense_category",
    entityId: id,
    branchId: null,
    before: c ?? null,
  });
}

/* ---------- closing ---------- */

/**
 * Closes one cash day: the counted cash against the expected, the
 * difference (with a note when not 0), what was handed to the management,
 * and what is carried to the next day. The whole day is frozen in `summary`.
 */
export function closeCashDay(
  ctx: OpContext,
  raw: CloseCashDayInput,
): CashDayClosing {
  const input = parse(CloseCashDayInput, raw);
  const { db } = ctx;
  const box = cashboxOrThrow(db, input.cashboxId);
  const why = closeBlocker({
    date: input.date,
    today: ctx.today,
    movements: movementsOf(db, box.id),
    closings: closingsOf(db, box.id),
  });
  if (why) throw conflict(why);
  const summary = summaryOf(db, box, input.date);
  const notes = input.notes?.trim() || null;
  const fig = closingFigures({
    expectedMinor: summary.expectedMinor,
    countedMinor: input.countedMinor,
    handedOverMinor: input.handedOverMinor,
    notes,
  });
  if (fig.issue) throw validation(fig.issue);

  const closing: CashDayClosing = {
    id: ctx.newId(),
    cashboxId: box.id,
    branchId: box.branchId,
    date: input.date,
    currency: box.currency,
    openingMinor: summary.openingMinor,
    expectedMinor: summary.expectedMinor,
    countedMinor: input.countedMinor,
    differenceMinor: fig.differenceMinor,
    handedOverMinor: input.handedOverMinor,
    carriedMinor: fig.carriedMinor,
    notes,
    summary,
    closedBy: ctx.actorId,
    closedAt: ctx.now,
    reopenedBy: null,
    reopenedAt: null,
    reopenReason: null,
  };
  db.cashDayClosings.push(closing);
  writeAudit(ctx, {
    action: "cash.close",
    entityType: "cash_day_closing",
    entityId: closing.id,
    branchId: box.branchId,
    after: closing,
    reason: notes,
  });
  return closing;
}

/**
 * Reopens the last closed day only, with a reason. The row stays with
 * who/when/why; closing again writes a new row.
 */
export function reopenCashDay(
  ctx: OpContext,
  closingId: Id,
  raw: ReopenCashDayInput,
): CashDayClosing {
  const { reason } = parse(ReopenCashDayInput, raw);
  const { db } = ctx;
  const closing = db.cashDayClosings.find((c) => c.id === closingId);
  if (!closing) throw notFound("إقفال اليوم");
  const why = reopenBlocker(closing, closingsOf(db, closing.cashboxId));
  if (why) throw conflict(why);
  const before = { ...closing };
  closing.reopenedBy = ctx.actorId;
  closing.reopenedAt = ctx.now;
  closing.reopenReason = reason;
  writeAudit(ctx, {
    action: "cash.reopen",
    entityType: "cash_day_closing",
    entityId: closing.id,
    branchId: closing.branchId,
    before,
    after: closing,
    reason,
  });
  return closing;
}
