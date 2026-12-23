/** Row → contract mapping of the receipts, and a family's receipts with their parts. */
import type { Selectable } from "kysely";
import { notFound } from "@/shared/errors";
import { can } from "@/shared/permissions";
import type {
  FamilyDetail,
  Id,
  Payment,
  PaymentAllocation,
  PaymentLine,
  PermissionAction,
  RateSnapshot,
  ReceiptSnapshot,
} from "@/shared/schemas";
import type { Db, Tx } from "../../db";
import type { DB } from "../../db/types";
import { listAccess } from "../access";
import { day, decimalText, ts, tsN, type Ctx } from "../setup/common";
import { receiptToken, type ReceiptKeys } from "./token";

export type Q = Db | Tx;

/** Forbidden without the permission at all, not found when the row is outside the caller's branches (02-api §4). */
export function onRow(ctx: Ctx, action: PermissionAction, branchId: Id, what: string): void {
  listAccess(ctx.actor, action, "payments");
  if (!can(ctx.actor.grants, action, "payments", { branchId })) throw notFound(what);
}

/**
 * The answer with its public code, derived again each time. What a request
 * saves (the row, the log, the stored answer of its key) never has it.
 */
export async function withToken(q: Q, keys: ReceiptKeys, payment: Payment): Promise<Payment> {
  const r = await q.selectFrom("payments").select("verificationKeyVersion").where("id", "=", payment.id).executeTakeFirst();
  const version = r?.verificationKeyVersion ?? null;
  return { ...payment, verificationToken: version === null ? null : receiptToken(keys, payment.id, version) };
}

/**
 * The receipt as the contract gives it. `token` is the public code: only the
 * answers that show or send one receipt derive it; the lists give null.
 */
export const paymentOf = (r: Selectable<DB["payments"]>, token: string | null = null): Payment => ({
  id: r.id,
  number: r.number,
  branchId: r.branchId,
  familyAccountId: r.familyAccountId,
  cashboxId: r.cashboxId,
  status: r.status as Payment["status"],
  currency: r.currency.trim(),
  exchangeRate: r.exchangeRate as RateSnapshot | null,
  receivedOn: day(r.receivedOn),
  notes: r.notes,
  idempotencyKey: r.idempotencyKey,
  verificationToken: token,
  receipt: r.receipt as ReceiptSnapshot | null,
  approvedBy: r.approvedBy,
  approvedAt: tsN(r.approvedAt),
  cancelReason: r.cancelReason,
  cancelledBy: r.cancelledBy,
  cancelledAt: tsN(r.cancelledAt),
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export const lineOf = (r: Selectable<DB["paymentLines"]>): PaymentLine => ({
  id: r.id,
  paymentId: r.paymentId,
  method: r.method as PaymentLine["method"],
  currency: r.currency.trim(),
  amountMinor: Number(r.amountMinor),
  rateToChargeCurrency: r.rateToChargeCurrency === null ? null : decimalText(String(r.rateToChargeCurrency)),
  convertedAmountMinor: r.convertedAmountMinor === null ? null : Number(r.convertedAmountMinor),
  reference: r.reference,
  attachmentId: r.attachmentId,
  foreign:
    r.foreignCurrency === null
      ? null
      : {
          currency: r.foreignCurrency.trim(),
          amountMinor: Number(r.foreignAmountMinor),
          rate: decimalText(String(r.foreignRate)),
        },
});

export const allocationOf = (r: Selectable<DB["paymentAllocations"]>): PaymentAllocation => ({
  id: r.id,
  paymentId: r.paymentId,
  chargeId: r.chargeId,
  amountMinor: Number(r.amountMinor),
  reversesAllocationId: r.reversesAllocationId,
  createdBy: r.createdBy,
  createdAt: ts(r.createdAt),
});

/** Whole amount of a receipt in its own currency. */
export const amountOfLines = (lines: readonly Pick<PaymentLine, "amountMinor" | "convertedAmountMinor">[]): number =>
  lines.reduce((s, l) => s + (l.convertedAmountMinor ?? l.amountMinor), 0);

/** The cashbox's last live closing, as the rules take it: none or one. */
export async function lastClosingOf(q: Q, cashboxId: Id) {
  const last = await q.selectFrom("cashDayClosings").select(["date", "carriedMinor"])
    .where("cashboxId", "=", cashboxId).where("reopenedAt", "is", null).orderBy("date", "desc").limit(1).executeTakeFirst();
  return last ? [{ date: day(last.date), carriedMinor: Number(last.carriedMinor), reopenedAt: null }] : [];
}

/** Every receipt of the family, whatever its state, newest first. */
export async function familyPayments(q: Q, familyId: Id): Promise<FamilyDetail["payments"]> {
  const payments = await q.selectFrom("payments").selectAll().where("familyAccountId", "=", familyId)
    .orderBy("receivedOn", "desc").orderBy("createdAt").orderBy("id").execute();
  if (payments.length === 0) return [];
  const ids = payments.map((p) => p.id);
  const lines = (await q.selectFrom("paymentLines").selectAll().where("paymentId", "in", ids).orderBy("createdAt").orderBy("id").execute()).map(lineOf);
  const allocations = (await q.selectFrom("paymentAllocations").selectAll().where("paymentId", "in", ids).orderBy("createdAt").orderBy("id").execute()).map(allocationOf);
  const refunds = await q.selectFrom("paymentRefunds").select(["paymentId", "amountMinor"]).where("paymentId", "in", ids).execute();
  return payments.map((p) => {
    const own = lines.filter((l) => l.paymentId === p.id);
    return {
      payment: paymentOf(p),
      lines: own,
      allocations: allocations.filter((a) => a.paymentId === p.id),
      amountMinor: amountOfLines(own),
      refundedMinor: refunds.filter((r) => r.paymentId === p.id).reduce((s, r) => s + Number(r.amountMinor), 0),
    };
  });
}
