import {
  CancelPaymentInput,
  CreatePaymentInput,
  type CashMovement,
  type Id,
  type Payment,
  type PaymentAllocation,
  type PaymentLine,
  type RateSnapshot,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import { allocatePayment } from "@/shared/finance";
import type { OpContext } from "../types";
import { writeAudit } from "./audit";
import {
  familyOrThrow,
  openChargesOf,
  paymentAmountMinor,
  settleFamily,
} from "./family";
import { findRate } from "./queries";

const paymentTotal = (lines: readonly Pick<PaymentLine, "amountMinor">[]) =>
  lines.reduce((s, l) => s + l.amountMinor, 0);

/**
 * Creates a family receipt (DEC-024). A repeated idempotencyKey returns the
 * existing payment instead of creating a second one (double-click / retry
 * safe). Allocation is automatic and happens on approval: a draft holds no
 * allocation, so it never reserves a sibling's balance.
 */
export function createPayment(
  ctx: OpContext,
  raw: CreatePaymentInput,
): Payment {
  const parsed = CreatePaymentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("راجع بيانات الإيصال", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;

  const existing = db.payments.find(
    (p) => p.idempotencyKey === input.idempotencyKey,
  );
  if (existing) {
    if (existing.familyAccountId !== input.familyAccountId) {
      throw conflict("مفتاح منع التكرار مستخدم لسند آخر");
    }
    return existing;
  }

  const family = familyOrThrow(db, input.familyAccountId);
  const cashbox = db.cashboxes.find((c) => c.id === input.cashboxId);
  if (!cashbox || cashbox.archivedAt) throw validation("الصندوق غير متاح");
  const branchId = cashbox.branchId;
  if (cashbox.currency !== input.currency)
    throw validation(
      "عملة الإيصال تختلف عن عملة الصندوق؛ اختر صندوقاً بنفس العملة",
    );
  const accepted = db.branchCurrencySettings.some(
    (s) =>
      s.branchId === branchId &&
      s.currency === input.currency &&
      s.acceptsPayments,
  );
  if (!accepted)
    throw validation(`العملة ${input.currency} غير مفعّلة للتحصيل في هذا الفرع`);
  if (input.lines.some((l) => l.currency !== input.currency)) {
    throw validation("الدفع بعملة غير عملة الرسوم غير مفعّل بعد");
  }
  for (const l of input.lines) {
    if (!cashbox.methods.includes(l.method))
      throw validation("طريقة الدفع غير مقبولة في هذا الصندوق");
  }

  let exchangeRate: RateSnapshot | null = null;
  const ref = db.school.referenceCurrency;
  if (input.currency !== ref) {
    const rate = findRate(db, input.currency, ref, input.receivedOn);
    if (!rate)
      throw validation(`لا يوجد سعر تحويل صالح بين ${input.currency} و ${ref}`);
    exchangeRate = {
      exchangeRateId: rate.id,
      baseCurrency: rate.baseCurrency,
      quoteCurrency: rate.quoteCurrency,
      rate: rate.rate,
      effectiveFrom: rate.effectiveFrom,
    };
  }

  // Checked now as well, so a surplus is refused before anything is saved.
  planFor(ctx, family.id, input.currency, paymentTotal(input.lines));

  const payment: Payment = {
    id: ctx.newId(),
    number: null,
    branchId,
    familyAccountId: family.id,
    cashboxId: cashbox.id,
    status: "draft",
    currency: input.currency,
    exchangeRate,
    receivedOn: input.receivedOn,
    notes: input.notes,
    idempotencyKey: input.idempotencyKey,
    approvedBy: null,
    approvedAt: null,
    cancelReason: null,
    cancelledBy: null,
    cancelledAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.payments.push(payment);
  for (const l of input.lines) {
    db.paymentLines.push({
      id: ctx.newId(),
      paymentId: payment.id,
      method: l.method,
      currency: l.currency,
      amountMinor: l.amountMinor,
      rateToChargeCurrency: null,
      convertedAmountMinor: null,
      reference: l.reference,
      attachmentId: null,
    });
  }
  writeAudit(ctx, {
    action: "payment.create",
    entityType: "payment",
    entityId: payment.id,
    branchId,
    after: payment,
  });

  return input.approve ? approvePayment(ctx, payment.id) : payment;
}

/** The automatic allocation; a surplus only under family_credit. */
function planFor(
  ctx: OpContext,
  familyId: Id,
  currency: string,
  amountMinor: number,
) {
  try {
    return allocatePayment(
      amountMinor,
      openChargesOf(ctx.db, familyId, currency),
      {
        allowCredit:
          ctx.db.school.financePolicy.refundPolicy === "family_credit",
      },
    );
  } catch (e) {
    throw validation(
      e instanceof Error ? e.message : "تعذّر احتساب الدفعة على الرسوم",
    );
  }
}

/** Draft -> approved. Assigns the next number of the branch sequence. */
export function approvePayment(ctx: OpContext, paymentId: Id): Payment {
  const { db } = ctx;
  const payment = db.payments.find((p) => p.id === paymentId);
  if (!payment) throw notFound("الإيصال");
  if (payment.status !== "draft")
    throw conflict("لا يُعتمد إلا سند في حالة مسودة");

  // Allocated now, on the balances as they are at approval.
  let plan: ReturnType<typeof planFor>;
  try {
    plan = planFor(
      ctx,
      payment.familyAccountId,
      payment.currency,
      paymentAmountMinor(db, payment.id),
    );
  } catch {
    throw conflict("المبلغ أكبر من المتبقي على ولي الأمر الآن؛ عدّل المبلغ");
  }

  const before = { ...payment };
  const branch = db.branches.find((b) => b.id === payment.branchId);
  if (!branch) throw notFound("الفرع");
  const seq = (db.paymentSequences[branch.id] ?? 0) + 1;
  db.paymentSequences[branch.id] = seq;

  payment.number = `RCPT-${branch.code}-${String(seq).padStart(6, "0")}`;
  payment.status = "approved";
  payment.approvedBy = ctx.actorId;
  payment.approvedAt = ctx.now;
  payment.updatedAt = ctx.now;
  for (const a of plan.allocations) {
    db.paymentAllocations.push({
      id: ctx.newId(),
      paymentId: payment.id,
      chargeId: a.chargeId,
      amountMinor: a.amountMinor,
      reversesAllocationId: null,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
    });
  }

  for (const line of db.paymentLines.filter(
    (l) => l.paymentId === payment.id,
  )) {
    const movement: CashMovement = {
      id: ctx.newId(),
      cashboxId: payment.cashboxId,
      branchId: payment.branchId,
      direction: "in",
      kind: "payment",
      amountMinor: line.amountMinor,
      currency: line.currency,
      sourceType: "payment",
      sourceId: payment.id,
      occurredOn: payment.receivedOn,
      reversesMovementId: null,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
    };
    db.cashMovements.push(movement);
  }
  writeAudit(ctx, {
    action: "payment.approve",
    entityType: "payment",
    entityId: payment.id,
    branchId: payment.branchId,
    before,
    after: payment,
  });
  return payment;
}

/**
 * Cancels without deleting anything: the number stays (never reused), what
 * is still allocated gets negative reversal rows (an allocation already moved
 * by a re-allocation is reversed only for what is left of it), and cash
 * movements get opposite rows. The family's balances return to before.
 */
export function cancelPayment(
  ctx: OpContext,
  paymentId: Id,
  raw: CancelPaymentInput,
): Payment {
  const parsed = CancelPaymentInput.safeParse(raw);
  if (!parsed.success) throw validation("سبب الإلغاء مطلوب");
  const { db } = ctx;
  const payment = db.payments.find((p) => p.id === paymentId);
  if (!payment) throw notFound("الإيصال");
  if (payment.status === "cancelled") throw conflict("الإيصال ملغى من قبل");
  if (payment.status === "refunded") throw conflict("لا يُلغى سند مسترد");

  const before = { ...payment };
  if (payment.status === "approved") {
    const mine = db.paymentAllocations.filter(
      (a) => a.paymentId === payment.id,
    );
    for (const a of mine.filter((x) => x.reversesAllocationId === null)) {
      const live =
        a.amountMinor +
        mine
          .filter((x) => x.reversesAllocationId === a.id)
          .reduce((s, x) => s + x.amountMinor, 0);
      if (live <= 0) continue;
      const reversal: PaymentAllocation = {
        id: ctx.newId(),
        paymentId: payment.id,
        chargeId: a.chargeId,
        amountMinor: -live,
        reversesAllocationId: a.id,
        createdBy: ctx.actorId,
        createdAt: ctx.now,
      };
      db.paymentAllocations.push(reversal);
    }
    const movements = db.cashMovements.filter(
      (m) =>
        m.sourceType === "payment" &&
        m.sourceId === payment.id &&
        m.kind === "payment",
    );
    for (const m of movements) {
      db.cashMovements.push({
        ...m,
        id: ctx.newId(),
        direction: "out",
        kind: "payment_reversal",
        occurredOn: ctx.today,
        reversesMovementId: m.id,
        createdBy: ctx.actorId,
        createdAt: ctx.now,
      });
    }
  }
  const wasApproved = payment.status === "approved";
  payment.status = "cancelled";
  payment.cancelReason = parsed.data.reason;
  payment.cancelledBy = ctx.actorId;
  payment.cancelledAt = ctx.now;
  payment.updatedAt = ctx.now;
  // Under family_credit, other unallocated money fills what reopened.
  if (wasApproved) settleFamily(ctx, payment.familyAccountId, payment.currency);

  writeAudit(ctx, {
    action: "payment.cancel",
    entityType: "payment",
    entityId: payment.id,
    branchId: payment.branchId,
    before,
    after: payment,
    reason: parsed.data.reason,
  });
  return payment;
}
