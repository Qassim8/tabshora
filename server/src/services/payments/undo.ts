/**
 * Undoing a receipt (docs/server/04-transactions.md §2 and §3): cancelling it
 * and giving money back. Nothing is edited or deleted: negative allocation
 * rows, opposite cash rows dated today, a reason and an audit row. Locks as
 * when receiving: the key's row, the family, the cashbox (shared), then the
 * receipt itself, whose state is read again under its lock. The rules and
 * messages are the mock's `mocks/ops/payments.ts`.
 */
import { isCashDayLocked } from "@/shared/cashDay";
import { conflict, notFound, validation } from "@/shared/errors";
import { planCancellation, planRefund, refundMethodOf, type AllocationReversal } from "@/shared/finance";
import { formatMoney, money } from "@/shared/money";
import { CancelPaymentInput, RefundPaymentInput, type Id, type IsoDate, type Payment, type PaymentLine, type PaymentRefund } from "@/shared/schemas";
import type { Tx } from "../../db";
import { lockInOrder } from "../../db/locks";
import { requirePermission } from "../access";
import { writeAudit } from "../audit";
import { financePolicyOf } from "../fees/common";
import { lockFamilies } from "../fees/locks";
import { writeAllocations } from "../fees/money";
import { settleFamily } from "../fees/settle";
import { runIdempotent } from "../idempotency";
import { ts, type Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { allocationOf, amountOfLines, lastClosingOf, lineOf, onRow, paymentOf, withToken } from "./common";
import { openChargesOf } from "./family";
import { assertCashDateOpen, auditOf, lockedFamily } from "./receive";
import type { ReceiptKeys } from "./token";

/** `POST /payments/:id/cancel`. */
export async function cancelPayment(ctx: Ctx, keys: ReceiptKeys, key: string, id: Id, raw: unknown): Promise<Payment> {
  const parsed = CancelPaymentInput.safeParse(raw);
  if (!parsed.success) throw validation("سبب الإلغاء مطلوب");
  const { reason } = parsed.data;
  const found = await receiptAt(ctx, id, "cancel");
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /payments/:id/cancel", body: { id, reason }, now: ctx.now },
    async (tx) => {
      const { payment, lines, today } = await lockReceipt(tx, ctx, found, id);
      // Read under the cashbox's lock: closing the day takes that row for itself.
      const closings = await lastClosingOf(tx, payment.cashboxId);
      const afterClosing = payment.status === "approved" && isCashDayLocked(payment.receivedOn, closings);
      if (afterClosing) requirePermission(ctx.actor, "cancel_closed", "payments", { branchId: payment.branchId });
      if (payment.status === "cancelled") throw conflict("الإيصال ملغى من قبل");
      if (payment.status === "refunded") throw conflict("لا يُلغى إيصال مسترد");
      if ((await refundedOf(tx, id)) > 0) throw conflict("لا يُلغى إيصال سُجّل عليه استرداد");

      const reversals = payment.status === "approved" ? await reverseEverything(tx, ctx, payment, today) : [];
      const row = await tx.updateTable("payments")
        .set({ status: "cancelled", cancelReason: reason, cancelledBy: ctx.actor.userId, cancelledAt: ctx.now, updatedAt: ctx.now })
        .where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      // Under family_credit, other unallocated money fills what reopened.
      if (payment.status === "approved") await settleFamily(tx, ctx, payment.familyAccountId, payment.currency);
      const cancelled = paymentOf(row);
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: afterClosing ? "payment.cancel_after_closing" : "payment.cancel",
        entityType: "payment",
        entityId: id,
        branchId: payment.branchId,
        before: { status: payment.status },
        after: { ...auditOf(cancelled, lines), reversals },
        reason,
        requestId: ctx.requestId,
      });
      return { status: 200, body: cancelled };
    },
  );
  return withToken(ctx.db, keys, out.body as Payment);
}

/**
 * `POST /payments/:id/refunds` (refundPolicy = manual only): first what the
 * receipt holds unused, then what it paid on charges, the last covered first,
 * so the payer owes that again. All of it given back = «مسترد».
 */
export async function refundPayment(ctx: Ctx, key: string, id: Id, raw: unknown): Promise<PaymentRefund> {
  const parsed = RefundPaymentInput.safeParse(raw);
  if (!parsed.success) throw validation("راجع مبلغ الاسترداد وسببه", parsed.error.issues);
  const { amountMinor, reason } = parsed.data;
  const found = await receiptAt(ctx, id, "refund");
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key, route: "POST /payments/:id/refunds", body: { id, amountMinor, reason }, now: ctx.now },
    async (tx) => {
      const { payment, lines, today } = await lockReceipt(tx, ctx, found, id);
      if ((await financePolicyOf(tx)).refundPolicy !== "manual") throw conflict("الاسترداد غير مفعّل في سياسات المالية");
      if (payment.status !== "approved") throw conflict("لا يُسترد إلا من إيصال مدفوع غير ملغى");
      const held = amountOfLines(lines) - (await refundedOf(tx, id));
      if (amountMinor > held)
        throw validation(`المبلغ أكبر مما بقي من الإيصال (${formatMoney(money(held, payment.currency))})`);

      const method = refundMethodOf(lines.map((l) => l.method));
      if (method === "cash") await assertCashDateOpen(tx, payment.cashboxId, today, today);
      const family = await lockedFamily(tx, payment.familyAccountId);
      const reversals = planRefund({
        amountMinor,
        heldMinor: held,
        allocations: await allocationsOf(tx, id),
        charges: await openChargesOf(tx, family, payment.currency),
      });
      await writeReversals(tx, ctx, id, reversals);
      const row = await tx.insertInto("paymentRefunds").values({
        paymentId: id,
        amountMinor,
        currency: payment.currency,
        method,
        reason,
        refundedOn: today,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
      }).returningAll().executeTakeFirstOrThrow();
      await tx.insertInto("cashMovements").values({
        cashboxId: payment.cashboxId,
        branchId: payment.branchId,
        direction: "out",
        kind: "refund",
        method,
        amountMinor,
        currency: payment.currency,
        sourceType: "payment",
        sourceId: id,
        occurredOn: today,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
      }).execute();
      if (amountMinor === held)
        await tx.updateTable("payments").set({ status: "refunded", updatedAt: ctx.now }).where("id", "=", id).execute();
      await settleFamily(tx, ctx, payment.familyAccountId, payment.currency);

      const refund: PaymentRefund = {
        id: row.id,
        paymentId: id,
        amountMinor,
        currency: payment.currency,
        method,
        reason,
        refundedOn: today,
        createdBy: ctx.actor.userId,
        createdAt: ts(row.createdAt),
      };
      await writeAudit(tx, {
        actorId: ctx.actor.userId,
        action: "payment.refund",
        entityType: "payment",
        entityId: id,
        branchId: payment.branchId,
        before: { status: payment.status, heldMinor: held },
        after: { number: payment.number, status: amountMinor === held ? "refunded" : payment.status, refund, reversals },
        reason,
        requestId: ctx.requestId,
      });
      return { status: 201, body: refund };
    },
  );
  return out.body as PaymentRefund;
}

/* ---------- inside the transaction ---------- */

type Found = { branchId: Id; familyAccountId: Id; cashboxId: Id };

/** Where the receipt is, for the permission and the locks: none of it ever changes. */
async function receiptAt(ctx: Ctx, id: Id, action: "cancel" | "refund"): Promise<Found> {
  const row = await ctx.db.selectFrom("payments").select(["branchId", "familyAccountId", "cashboxId"]).where("id", "=", id).executeTakeFirst();
  if (!row) throw notFound("الإيصال");
  onRow(ctx, action, row.branchId, "الإيصال");
  return row;
}

/** The locks in their order, then the receipt as it is now. */
async function lockReceipt(tx: Tx, ctx: Ctx, found: Found, id: Id): Promise<{ payment: Payment; lines: PaymentLine[]; today: IsoDate }> {
  await lockFamilies(tx, [found.familyAccountId]);
  await lockInOrder(tx, { cashboxes: [found.cashboxId], cashboxMode: "share" });
  const row = await tx.selectFrom("payments").selectAll().where("id", "=", id).forUpdate().executeTakeFirstOrThrow();
  const lines = await tx.selectFrom("paymentLines").selectAll().where("paymentId", "=", id).orderBy("createdAt").orderBy("id").execute();
  return { payment: paymentOf(row), lines: lines.map(lineOf), today: await todayFor(tx, ctx.now, row.branchId) };
}

const allocationsOf = async (tx: Tx, paymentId: Id) =>
  (await tx.selectFrom("paymentAllocations").selectAll().where("paymentId", "=", paymentId).orderBy("createdAt").orderBy("id").execute()).map(allocationOf);

async function refundedOf(tx: Tx, paymentId: Id): Promise<number> {
  const rows = await tx.selectFrom("paymentRefunds").select("amountMinor").where("paymentId", "=", paymentId).execute();
  return rows.reduce((s, r) => s + Number(r.amountMinor), 0);
}

const writeReversals = (tx: Tx, ctx: Ctx, paymentId: Id, reversals: readonly AllocationReversal[]) =>
  writeAllocations(tx, reversals.map((r) => ({
    paymentId,
    chargeId: r.chargeId,
    amountMinor: -r.amountMinor,
    reversesAllocationId: r.allocationId,
    createdBy: ctx.actor.userId,
    createdAt: ctx.now,
  })));

/**
 * What the receipt still holds on charges, and its cash rows the other way.
 * The money goes back today, never on the receipt's own day: a closed day
 * does not change (DEC-030).
 */
async function reverseEverything(tx: Tx, ctx: Ctx, payment: Payment, today: IsoDate): Promise<AllocationReversal[]> {
  const reversals = planCancellation(await allocationsOf(tx, payment.id));
  await writeReversals(tx, ctx, payment.id, reversals);
  const movements = await tx.selectFrom("cashMovements").selectAll()
    .where("sourceType", "=", "payment").where("sourceId", "=", payment.id).where("kind", "=", "payment")
    .orderBy("createdAt").orderBy("id").execute();
  if (movements.some((m) => m.method === "cash")) await assertCashDateOpen(tx, payment.cashboxId, today, today);
  if (movements.length > 0)
    await tx.insertInto("cashMovements").values(movements.map((m) => ({
      cashboxId: m.cashboxId,
      branchId: m.branchId,
      direction: "out",
      kind: "payment_reversal",
      method: m.method,
      amountMinor: m.amountMinor,
      currency: m.currency,
      sourceType: m.sourceType,
      sourceId: m.sourceId,
      occurredOn: today,
      reversesMovementId: m.id,
      createdBy: ctx.actor.userId,
      createdAt: ctx.now,
    }))).execute();
  return reversals;
}
