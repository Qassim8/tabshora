import {
  CancelChargeInput,
  CreateChargeAdjustmentInput,
  type ChargeAdjustment,
  type Id,
  type StudentCharge,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import {
  validateAdjustment,
  validateChargeCancellation,
} from "@/shared/finance";
import type { OpContext } from "../types";
import { writeAudit } from "./audit";
import { effectiveAllocations } from "./queries";

function chargeOrThrow(ctx: OpContext, id: Id): StudentCharge {
  const charge = ctx.db.studentCharges.find((c) => c.id === id);
  if (!charge) throw notFound("القسط");
  return charge;
}

/**
 * Adds a discount (negative) or surcharge (positive). DEC-010: a discount
 * may not take the net below what was actually paid.
 */
export function addChargeAdjustment(
  ctx: OpContext,
  raw: CreateChargeAdjustmentInput,
): ChargeAdjustment {
  const parsed = CreateChargeAdjustmentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات التعديل غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  const charge = chargeOrThrow(ctx, input.chargeId);
  try {
    validateAdjustment(
      charge,
      db.chargeAdjustments.filter((a) => a.chargeId === charge.id),
      effectiveAllocations(db).filter((a) => a.chargeId === charge.id),
      input.amountMinor,
    );
  } catch (e) {
    throw validation(e instanceof Error ? e.message : "تعديل غير صالح");
  }

  const row: ChargeAdjustment = {
    id: ctx.newId(),
    chargeId: charge.id,
    kind: input.kind,
    amountMinor: input.amountMinor,
    reason: input.reason,
    createdBy: ctx.actorId,
    createdAt: ctx.now,
    approvedBy: null,
  };
  db.chargeAdjustments.push(row);
  writeAudit(ctx, {
    action: "charge.adjust",
    entityType: "charge_adjustment",
    entityId: row.id,
    branchId: charge.branchId,
    after: row,
    reason: row.reason,
  });
  return row;
}

/**
 * Cancels a charge (lifecycle only, no deletion). Refused while any payment
 * is effectively allocated to it, or while a draft still points at it.
 */
export function cancelCharge(
  ctx: OpContext,
  chargeId: Id,
  raw: CancelChargeInput,
): StudentCharge {
  const parsed = CancelChargeInput.safeParse(raw);
  if (!parsed.success) throw validation("سبب الإلغاء مطلوب");
  const { db } = ctx;
  const charge = chargeOrThrow(ctx, chargeId);
  try {
    validateChargeCancellation(
      charge,
      effectiveAllocations(db).filter((a) => a.chargeId === charge.id),
    );
  } catch (e) {
    throw conflict(e instanceof Error ? e.message : "لا يمكن إلغاء القسط");
  }
  const drafts = new Set(
    db.payments.filter((p) => p.status === "draft").map((p) => p.id),
  );
  if (
    db.paymentAllocations.some(
      (a) => a.chargeId === charge.id && drafts.has(a.paymentId),
    )
  ) {
    throw conflict("يوجد سند مسودة موزع على هذا القسط؛ ألغِه أولاً");
  }

  const before = { ...charge };
  charge.lifecycle = "cancelled";
  charge.cancelReason = parsed.data.reason;
  charge.cancelledBy = ctx.actorId;
  charge.cancelledAt = ctx.now;
  charge.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "charge.cancel",
    entityType: "student_charge",
    entityId: charge.id,
    branchId: charge.branchId,
    before,
    after: charge,
    reason: parsed.data.reason,
  });
  return charge;
}
