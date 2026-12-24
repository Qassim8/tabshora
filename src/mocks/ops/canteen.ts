/** The canteen's writes (DEC-049). The server's are `services/canteen.ts`. */
import {
  CANTEEN_CANCELLED,
  CANTEEN_DAY_TAKEN,
  canteenDateProblem,
} from "@/shared/canteen";
import { conflict, notFound, validation } from "@/shared/errors";
import {
  CancelCanteenInput,
  CreateCanteenPurchaseInput,
  CreateCanteenRevenueInput,
  UpdateCanteenPurchaseInput,
  UpdateCanteenRevenueInput,
  type CanteenPurchase,
  type CanteenRevenue,
  type Id,
  type IsoDate,
} from "@/shared/schemas";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { parse } from "./cash";
import { branchCurrency } from "./queries";

const checkDate = (ctx: OpContext, date: IsoDate) => {
  const why = canteenDateProblem(date, ctx.today);
  if (why) throw validation(why);
};

/** The common part of a new row: its branch's currency, recorded, by the actor. */
function newRow(ctx: OpContext, branchId: Id) {
  const branch = ctx.db.branches.find((b) => b.id === branchId);
  if (!branch || branch.archivedAt) throw notFound("الفرع");
  return {
    id: ctx.newId(),
    branchId,
    currency: branchCurrency(ctx.db, branchId),
    status: "recorded" as const,
    cancelReason: null,
    cancelledBy: null,
    cancelledAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
}

const dayIsFree = (db: MockDb, branchId: Id, date: IsoDate, except?: Id) => {
  if (
    db.canteenRevenues.some(
      (r) =>
        r.branchId === branchId &&
        r.date === date &&
        r.status === "recorded" &&
        r.id !== except,
    )
  )
    throw conflict(CANTEEN_DAY_TAKEN);
};

type Kind = "canteen_revenue" | "canteen_purchase";

const audit = (
  ctx: OpContext,
  kind: Kind,
  verb: "create" | "update" | "cancel",
  after: CanteenRevenue | CanteenPurchase,
  more: { before?: object; reason?: string } = {},
) =>
  writeAudit(ctx, {
    action: `${kind}.${verb}`,
    entityType: kind,
    entityId: after.id,
    branchId: after.branchId,
    after,
    ...more,
  });

/** Writes the new values on the row, with what it was in the log. */
function change<T extends CanteenRevenue | CanteenPurchase>(
  ctx: OpContext,
  kind: Kind,
  row: T,
  patch: Partial<T>,
): T {
  const before = { ...row };
  Object.assign(row, patch, { updatedAt: ctx.now });
  audit(ctx, kind, "update", row, { before });
  return row;
}

function cancel<T extends CanteenRevenue | CanteenPurchase>(
  ctx: OpContext,
  kind: Kind,
  row: T,
  raw: CancelCanteenInput,
): T {
  const { reason } = parse(CancelCanteenInput, raw);
  if (row.status !== "recorded") throw conflict(CANTEEN_CANCELLED);
  const before = { ...row };
  Object.assign(row, {
    status: "cancelled",
    cancelReason: reason,
    cancelledBy: ctx.actorId,
    cancelledAt: ctx.now,
    updatedAt: ctx.now,
  });
  audit(ctx, kind, "cancel", row, { before, reason });
  return row;
}

export function createCanteenRevenue(
  ctx: OpContext,
  raw: CreateCanteenRevenueInput,
): CanteenRevenue {
  const { branchId, ...input } = parse(CreateCanteenRevenueInput, raw);
  const base = newRow(ctx, branchId);
  checkDate(ctx, input.date);
  dayIsFree(ctx.db, branchId, input.date);
  const row: CanteenRevenue = {
    ...base,
    ...input,
    notes: input.notes || null,
  };
  ctx.db.canteenRevenues.push(row);
  audit(ctx, "canteen_revenue", "create", row);
  return row;
}

export function updateCanteenRevenue(
  ctx: OpContext,
  row: CanteenRevenue,
  raw: UpdateCanteenRevenueInput,
): CanteenRevenue {
  const input = parse(UpdateCanteenRevenueInput, raw);
  if (row.status !== "recorded") throw conflict(CANTEEN_CANCELLED);
  checkDate(ctx, input.date);
  dayIsFree(ctx.db, row.branchId, input.date, row.id);
  return change(ctx, "canteen_revenue", row, {
    ...input,
    notes: input.notes || null,
  });
}

export const cancelCanteenRevenue = (
  ctx: OpContext,
  row: CanteenRevenue,
  raw: CancelCanteenInput,
) => cancel(ctx, "canteen_revenue", row, raw);

export function createCanteenPurchase(
  ctx: OpContext,
  raw: CreateCanteenPurchaseInput,
): CanteenPurchase {
  const { branchId, ...input } = parse(CreateCanteenPurchaseInput, raw);
  const base = newRow(ctx, branchId);
  checkDate(ctx, input.date);
  const row: CanteenPurchase = { ...base, ...input };
  ctx.db.canteenPurchases.push(row);
  audit(ctx, "canteen_purchase", "create", row);
  return row;
}

export function updateCanteenPurchase(
  ctx: OpContext,
  row: CanteenPurchase,
  raw: UpdateCanteenPurchaseInput,
): CanteenPurchase {
  const input = parse(UpdateCanteenPurchaseInput, raw);
  if (row.status !== "recorded") throw conflict(CANTEEN_CANCELLED);
  checkDate(ctx, input.date);
  return change(ctx, "canteen_purchase", row, input);
}

export const cancelCanteenPurchase = (
  ctx: OpContext,
  row: CanteenPurchase,
  raw: CancelCanteenInput,
) => cancel(ctx, "canteen_purchase", row, raw);
