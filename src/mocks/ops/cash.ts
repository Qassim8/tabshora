import {
  CancelExpenseInput,
  CreateExpenseInput,
  ExpenseCategoryInput,
  UpdateExpenseInput,
  type Cashbox,
  type Expense,
  type ExpenseCategory,
  type Id,
} from "@/shared/schemas";
import {
  dayPassed,
  sameCategoryName,
  type CategoryRef,
} from "@/shared/expenses";
import { conflict, notFound, validation } from "@/shared/errors";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";

/** Where a branch's money is written: its one ledger. */
export function ledgerOfBranch(db: MockDb, branchId: Id): Cashbox {
  const box = db.cashboxes.find(
    (c) => c.branchId === branchId && c.archivedAt === null,
  );
  if (!box) throw notFound("الفرع");
  return box;
}

/** The category of an expense, by the expense's id. */
export const categoryOfExpense =
  (db: MockDb) =>
  (expenseId: Id): CategoryRef | null => {
    const e = db.expenses.find((x) => x.id === expenseId);
    const c = e && db.expenseCategories.find((x) => x.id === e.categoryId);
    return c ? { id: c.id, name: c.name } : null;
  };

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

/** Records an expense dated today or earlier, and its line in the ledger. */
export function createExpense(
  ctx: OpContext,
  raw: CreateExpenseInput,
): Expense {
  const input = parse(CreateExpenseInput, raw);
  const { db } = ctx;
  const box = ledgerOfBranch(db, input.branchId);
  activeCategory(db, input.categoryId);
  if (input.date > ctx.today)
    throw validation("لا يُسجَّل مصروف بتاريخ بعد اليوم");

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
 * Edits an expense (DEC-038: movements are append-only, so an edit reverses
 * the live movement on its own day and writes a new one with the new values,
 * and the expense row is updated).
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
  activeCategory(db, input.categoryId, expense.categoryId);
  if (input.date > ctx.today)
    throw validation("لا يُسجَّل مصروف بتاريخ بعد اليوم");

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
 * Cancels without deleting: a reversing movement dated today, so an earlier
 * day keeps its figures (DEC-023, DEC-050).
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
  const late = dayPassed(expense.date, ctx.today);

  const m = liveMovementOf(db, expense.id);
  if (m)
    db.cashMovements.push({
      ...m,
      id: ctx.newId(),
      direction: "in",
      kind: "expense_reversal",
      occurredOn: ctx.today,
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
    cancelledOn: ctx.today,
    updatedAt: ctx.now,
  });
  writeAudit(ctx, {
    action: late ? "expense.cancel_after_closing" : "expense.cancel",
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
