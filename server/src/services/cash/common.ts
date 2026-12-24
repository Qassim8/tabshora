/**
 * What the expense and accounting services share: row → contract mapping,
 * who reaches a row, and the ledger a branch's money is written in.
 */
import { type Selectable } from "kysely";
import { notFound } from "@/shared/errors";
import { can } from "@/shared/permissions";
import type { CashMovement, Expense, ExpenseCategory, Id, PaymentMethod, PermissionAction, Resource } from "@/shared/schemas";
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

/** Where a branch's money is written: its one ledger. */
export async function ledgerOf(q: Q, branchId: Id): Promise<{ id: Id; currency: string }> {
  const r = await q.selectFrom("cashboxes").select(["id", "currency"]).where("branchId", "=", branchId).where("archivedAt", "is", null)
    .orderBy("createdAt").orderBy("id").executeTakeFirst();
  if (!r) throw notFound("الفرع");
  return { id: r.id, currency: r.currency.trim() };
}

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
