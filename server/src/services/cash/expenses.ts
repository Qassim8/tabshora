/**
 * Expenses and their categories (docs/server/04-transactions.md §7). Locks:
 * the key's row, the cashbox (shared, whatever the method: an expense changes
 * only while its day is open), the expense, then its category. The ledger is
 * append-only: an edit is a reversal on the old day and a new row, never a
 * change in place. The rules and messages are the mock's `mocks/ops/cash.ts`.
 */
import { CANCEL_CLOSED_EXPENSE, EDIT_OWN_EXPENSE_ONLY, expenseRights, isCashDayLocked, sameCategoryName } from "@/shared/cashDay";
import { conflict, forbidden, notFound, validation } from "@/shared/errors";
import {
  CancelExpenseInput,
  CreateExpenseInput,
  ExpenseCategoryInput,
  UpdateExpenseInput,
  type Expense,
  type ExpenseCategory,
  type Id,
  type IsoDate,
} from "@/shared/schemas";
import type { Tx } from "../../db";
import { lockInOrder } from "../../db/locks";
import { inTransaction } from "../../db/transaction";
import { requirePermission } from "../access";
import { writeAudit } from "../audit";
import { runIdempotent } from "../idempotency";
import { lastClosingOf } from "../payments/common";
import { assertCashDateOpen } from "../payments/receive";
import { parse, type Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { boxAt, categoryOf, expenseOf, onBranch } from "./common";

const AFTER_TODAY = "لا يُسجَّل مصروف بتاريخ بعد اليوم";

/** `POST /expenses`. */
export async function createExpense(ctx: Ctx, key: string, raw: unknown): Promise<Expense> {
  const input = parse(CreateExpenseInput, raw);
  const { branchId } = await boxAt(ctx.db, input.cashboxId);
  onBranch(ctx, "create", "expenses", branchId, "الصندوق");
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /expenses", body: input, now: ctx.now },
    async (tx) => {
      await lockInOrder(tx, { cashboxes: [input.cashboxId], cashboxMode: "share" });
      const box = await boxAt(tx, input.cashboxId);
      const today = await todayFor(tx, ctx.now, box.branchId);
      await usableCategory(tx, input.categoryId);
      if (input.date > today) throw validation(AFTER_TODAY);
      if (input.method === "cash") await assertCashDateOpen(tx, box.id, input.date, today);
      const row = await tx.insertInto("expenses").values({
        branchId: box.branchId,
        cashboxId: box.id,
        categoryId: input.categoryId,
        date: input.date,
        amountMinor: input.amountMinor,
        currency: box.currency,
        method: input.method,
        description: input.description,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      }).returningAll().executeTakeFirstOrThrow();
      const expense = expenseOf(row);
      await writeSpent(tx, ctx, expense);
      await audit(tx, ctx, "expense.create", expense, {});
      return { status: 201, body: expense };
    },
  );
  return out.body as Expense;
}

/** `PUT /expenses/:id`: while its day is open; a closed day's expense is cancelled instead. */
export async function updateExpense(ctx: Ctx, key: string, id: Id, raw: unknown): Promise<Expense> {
  const input = parse(UpdateExpenseInput, raw);
  const found = await expenseAt(ctx, id);
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "PUT /expenses/:id", body: { id, ...input }, now: ctx.now },
    async (tx) => {
      const { expense, today, dayClosed } = await lockExpense(tx, ctx, found, id);
      if (!expenseRights({ expense, dayClosed, grants: ctx.actor.grants, actorId: ctx.actor.userId }).canEdit) {
        requirePermission(ctx.actor, "update", "expenses", { branchId: expense.branchId });
        if (expense.status !== "recorded") throw conflict("المصروف ملغى؛ لا يُعدَّل");
        if (dayClosed) throw conflict("أُقفل يوم هذا المصروف فلا يُعدَّل؛ يلغيه المحاسب ثم يُسجَّل من جديد");
        throw forbidden(EDIT_OWN_EXPENSE_ONLY);
      }
      await usableCategory(tx, input.categoryId, expense.categoryId);
      if (input.date > today) throw validation(AFTER_TODAY);
      if (input.method === "cash") await assertCashDateOpen(tx, expense.cashboxId, input.date, today);
      await reverseSpent(tx, ctx, expense, expense.date);
      const row = await tx.updateTable("expenses").set({
        categoryId: input.categoryId,
        date: input.date,
        amountMinor: input.amountMinor,
        method: input.method,
        description: input.description,
        updatedAt: ctx.now,
      }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      const edited = expenseOf(row);
      await writeSpent(tx, ctx, edited);
      await audit(tx, ctx, "expense.update", edited, { before: expense });
      return { status: 200, body: edited };
    },
  );
  return out.body as Expense;
}

/** `POST /expenses/:id/cancel`: on its own day while that is open, else on today; a closed day never changes. */
export async function cancelExpense(ctx: Ctx, key: string, id: Id, raw: unknown): Promise<Expense> {
  const { reason } = parse(CancelExpenseInput, raw);
  const found = await expenseAt(ctx, id);
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /expenses/:id/cancel", body: { id, reason }, now: ctx.now },
    async (tx) => {
      const { expense, today, dayClosed } = await lockExpense(tx, ctx, found, id);
      if (expense.status === "cancelled") throw conflict("المصروف ملغى من قبل");
      if (!expenseRights({ expense, dayClosed, grants: ctx.actor.grants, actorId: ctx.actor.userId }).canCancel)
        throw forbidden(dayClosed ? CANCEL_CLOSED_EXPENSE : undefined);
      const on = dayClosed ? today : expense.date;
      if (expense.method === "cash") await assertCashDateOpen(tx, expense.cashboxId, on, today);
      await reverseSpent(tx, ctx, expense, on);
      const row = await tx.updateTable("expenses").set({
        status: "cancelled",
        cancelReason: reason,
        cancelledBy: ctx.actor.userId,
        cancelledAt: ctx.now,
        cancelledOn: on,
        updatedAt: ctx.now,
      }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      const cancelled = expenseOf(row);
      await audit(tx, ctx, dayClosed ? "expense.cancel_after_closing" : "expense.cancel", cancelled, { before: expense, reason });
      return { status: 200, body: cancelled };
    },
  );
  return out.body as Expense;
}

/* ---------- inside the transaction ---------- */

type Found = { cashboxId: Id };

/** Where the expense is, for the permission and the lock: neither ever changes. */
async function expenseAt(ctx: Ctx, id: Id): Promise<Found> {
  const row = await ctx.db.selectFrom("expenses").select(["branchId", "cashboxId"]).where("id", "=", id).executeTakeFirst();
  if (!row) throw notFound("المصروف");
  onBranch(ctx, "view", "expenses", row.branchId, "المصروف");
  return row;
}

/** The locks in their order, then the expense as it is now. */
async function lockExpense(tx: Tx, ctx: Ctx, found: Found, id: Id) {
  await lockInOrder(tx, { cashboxes: [found.cashboxId], cashboxMode: "share" });
  const expense = expenseOf(await tx.selectFrom("expenses").selectAll().where("id", "=", id).forUpdate().executeTakeFirstOrThrow());
  return {
    expense,
    today: await todayFor(tx, ctx.now, expense.branchId),
    dayClosed: isCashDayLocked(expense.date, await lastClosingOf(tx, expense.cashboxId)),
  };
}

/** Held to the end, so the category is not switched off meanwhile. An expense may keep the one it has. */
async function usableCategory(tx: Tx, id: Id, current?: Id): Promise<void> {
  const c = await tx.selectFrom("expenseCategories").select("archivedAt").where("id", "=", id).forShare().executeTakeFirst();
  if (!c) throw validation("اختر تصنيف المصروف");
  if (c.archivedAt !== null && id !== current) throw validation("هذا التصنيف معطَّل؛ اختر تصنيفاً آخر");
}

const writeSpent = (tx: Tx, ctx: Ctx, e: Expense) =>
  tx.insertInto("cashMovements").values({
    cashboxId: e.cashboxId,
    branchId: e.branchId,
    direction: "out",
    kind: "expense",
    method: e.method,
    amountMinor: e.amountMinor,
    currency: e.currency,
    sourceType: "expense",
    sourceId: e.id,
    occurredOn: e.date,
    createdBy: ctx.actor.userId,
    createdAt: ctx.now,
  }).execute();

/** Undoes the expense's live movement (the one no reversal points at) on the given day. */
async function reverseSpent(tx: Tx, ctx: Ctx, e: Expense, on: IsoDate): Promise<void> {
  const live = await tx.selectFrom("cashMovements as m").selectAll("m")
    .where("m.sourceType", "=", "expense").where("m.sourceId", "=", e.id).where("m.kind", "=", "expense")
    .where((eb) => eb.not(eb.exists(eb.selectFrom("cashMovements as r").select("r.id").whereRef("r.reversesMovementId", "=", "m.id"))))
    .executeTakeFirstOrThrow();
  await tx.insertInto("cashMovements").values({
    cashboxId: live.cashboxId,
    branchId: live.branchId,
    direction: "in",
    kind: "expense_reversal",
    method: live.method,
    amountMinor: live.amountMinor,
    currency: live.currency,
    sourceType: live.sourceType,
    sourceId: live.sourceId,
    occurredOn: on,
    reversesMovementId: live.id,
    createdBy: ctx.actor.userId,
    createdAt: ctx.now,
  }).execute();
}

const audit = (tx: Tx, ctx: Ctx, action: string, after: Expense, o: { before?: Expense; reason?: string }) =>
  writeAudit(tx, {
    actorId: ctx.actor.userId,
    action,
    entityType: "expense",
    entityId: after.id,
    branchId: after.branchId,
    before: o.before,
    after,
    reason: o.reason,
    requestId: ctx.requestId,
  });

/* ---------- categories (school-wide) ---------- */

const auditCategory = (tx: Tx, ctx: Ctx, action: string, id: Id, o: { before?: ExpenseCategory; after?: ExpenseCategory }) =>
  writeAudit(tx, { actorId: ctx.actor.userId, action, entityType: "expense_category", entityId: id, ...o, requestId: ctx.requestId });

/** `POST /expense-categories`. Two at once: the unique index decides. */
export async function createExpenseCategory(ctx: Ctx, raw: unknown): Promise<ExpenseCategory> {
  requirePermission(ctx.actor, "create", "expense_categories");
  const { name } = parse(ExpenseCategoryInput, raw);
  return inTransaction(ctx.db, async (tx) => {
    const names = await tx.selectFrom("expenseCategories").select("name").execute();
    if (names.some((c) => sameCategoryName(c.name, name))) throw conflict("يوجد تصنيف بهذا الاسم");
    const c = categoryOf(await tx.insertInto("expenseCategories")
      .values({ name, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now }).returningAll().executeTakeFirstOrThrow());
    await auditCategory(tx, ctx, "expense_category.create", c.id, { after: c });
    return c;
  });
}

async function lockCategory(tx: Tx, id: Id): Promise<ExpenseCategory> {
  const c = await tx.selectFrom("expenseCategories").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
  if (!c) throw notFound("التصنيف");
  return categoryOf(c);
}

/** `POST /expense-categories/:id/active`: a used one is switched off, kept for its expenses. */
export async function setExpenseCategoryActive(ctx: Ctx, id: Id, active: boolean): Promise<ExpenseCategory> {
  requirePermission(ctx.actor, "update", "expense_categories");
  return inTransaction(ctx.db, async (tx) => {
    const before = await lockCategory(tx, id);
    const after = categoryOf(await tx.updateTable("expenseCategories")
      .set({ archivedAt: active ? null : ctx.now, updatedAt: ctx.now }).where("id", "=", id).returningAll().executeTakeFirstOrThrow());
    await auditCategory(tx, ctx, active ? "expense_category.enable" : "expense_category.disable", id, { before, after });
    return after;
  });
}

/** `DELETE /expense-categories/:id`: only one no expense ever used. */
export async function deleteExpenseCategory(ctx: Ctx, id: Id): Promise<void> {
  requirePermission(ctx.actor, "update", "expense_categories");
  await inTransaction(ctx.db, async (tx) => {
    const before = await lockCategory(tx, id);
    if (await tx.selectFrom("expenses").select("id").where("categoryId", "=", id).limit(1).executeTakeFirst())
      throw conflict("هذا التصنيف مستخدم في مصروفات؛ عطّله بدل حذفه");
    await tx.deleteFrom("expenseCategories").where("id", "=", id).execute();
    await auditCategory(tx, ctx, "expense_category.delete", id, { before });
  });
}
