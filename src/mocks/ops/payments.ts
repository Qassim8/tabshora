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
import {
  openChargesOf,
  suggestAllocation,
  validateAllocation,
} from "@/shared/finance";
import { money } from "@/shared/money";
import type { OpContext } from "../types";
import { writeAudit } from "./audit";
import { activeEnrollment, effectiveAllocations, findRate } from "./queries";

const paymentTotal = (lines: readonly Pick<PaymentLine, "amountMinor">[]) =>
  lines.reduce((s, l) => s + l.amountMinor, 0);

function openChargesForStudent(
  ctx: OpContext,
  studentId: Id,
  excludePaymentId?: Id,
) {
  const { db } = ctx;
  const charges = db.studentCharges.filter((c) => c.studentId === studentId);
  const ids = new Set(charges.map((c) => c.id));
  const adjustments = db.chargeAdjustments.filter((a) => ids.has(a.chargeId));
  const allocations = effectiveAllocations(db).filter(
    (a) => ids.has(a.chargeId) && a.paymentId !== excludePaymentId,
  );
  return openChargesOf(charges, adjustments, allocations);
}

/**
 * Creates a receipt. A repeated idempotencyKey returns the existing payment
 * instead of creating a second one (double-click / retry safe).
 */
export function createPayment(
  ctx: OpContext,
  raw: CreatePaymentInput,
): Payment {
  const parsed = CreatePaymentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات السند غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;

  const existing = db.payments.find(
    (p) => p.idempotencyKey === input.idempotencyKey,
  );
  if (existing) {
    if (existing.studentId !== input.studentId) {
      throw conflict("مفتاح منع التكرار مستخدم لسند آخر");
    }
    return existing;
  }

  const student = db.students.find((s) => s.id === input.studentId);
  if (!student) throw notFound("الطالب");
  const enrollment = activeEnrollment(db, student.id);
  if (!enrollment) throw validation("لا يوجد تسجيل نشط للطالب في العام الحالي");
  const branchId = enrollment.branchId;

  const cashbox = db.cashboxes.find((c) => c.id === input.cashboxId);
  if (!cashbox || cashbox.branchId !== branchId || cashbox.archivedAt) {
    throw validation("الصندوق لا يتبع فرع الطالب");
  }
  if (cashbox.currency !== input.currency)
    throw validation("عملة السند تختلف عن عملة الصندوق");
  const accepted = db.branchCurrencySettings.some(
    (s) =>
      s.branchId === branchId &&
      s.currency === input.currency &&
      s.acceptsPayments,
  );
  if (!accepted)
    throw validation(`العملة ${input.currency} غير مفعّلة للتحصيل في هذا الفرع`);
  if (input.lines.some((l) => l.currency !== input.currency)) {
    throw validation("الدفع بعملة تختلف عن عملة السند غير مفعّل بعد");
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

  const amount = money(paymentTotal(input.lines), input.currency);
  const open = openChargesForStudent(ctx, student.id);
  let plan: { chargeId: Id; amountMinor: number }[];
  if (input.allocations) {
    try {
      validateAllocation(amount, input.allocations, open);
    } catch (e) {
      throw validation(e instanceof Error ? e.message : "توزيع غير صالح");
    }
    plan = input.allocations;
  } else {
    const suggestion = suggestAllocation(amount, open);
    if (suggestion.unallocated.amountMinor > 0) {
      throw validation("مبلغ السند يتجاوز إجمالي المستحق على الطالب");
    }
    plan = suggestion.allocations;
  }
  if (plan.reduce((s, a) => s + a.amountMinor, 0) !== amount.amountMinor) {
    throw validation("يجب توزيع كامل مبلغ السند على المستحقات");
  }

  const payment: Payment = {
    id: ctx.newId(),
    number: null,
    branchId,
    studentId: student.id,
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
  for (const a of plan) {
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
  writeAudit(ctx, {
    action: "payment.create",
    entityType: "payment",
    entityId: payment.id,
    branchId,
    after: payment,
  });

  return input.approve ? approvePayment(ctx, payment.id) : payment;
}

/** Draft -> approved. Assigns the next number of the branch sequence. */
export function approvePayment(ctx: OpContext, paymentId: Id): Payment {
  const { db } = ctx;
  const payment = db.payments.find((p) => p.id === paymentId);
  if (!payment) throw notFound("السند");
  if (payment.status !== "draft")
    throw conflict("لا يُعتمد إلا سند في حالة مسودة");

  // Balances may have changed since the draft was saved.
  const open = openChargesForStudent(ctx, payment.studentId, payment.id);
  const mine = db.paymentAllocations.filter((a) => a.paymentId === payment.id);
  try {
    validateAllocation(
      money(
        paymentTotal(db.paymentLines.filter((l) => l.paymentId === payment.id)),
        payment.currency,
      ),
      mine,
      open,
    );
  } catch {
    throw conflict("تغيّرت أرصدة الطالب منذ حفظ المسودة، راجع التوزيع");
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
 * Cancels without deleting anything: the number stays (never reused),
 * allocations and cash movements get negative/opposite reversal rows.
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
  if (!payment) throw notFound("السند");
  if (payment.status === "cancelled") throw conflict("السند ملغى مسبقاً");
  if (payment.status === "refunded") throw conflict("لا يُلغى سند مسترد");

  const before = { ...payment };
  if (payment.status === "approved") {
    const originals = db.paymentAllocations.filter(
      (a) => a.paymentId === payment.id && a.reversesAllocationId === null,
    );
    for (const a of originals) {
      const reversal: PaymentAllocation = {
        id: ctx.newId(),
        paymentId: payment.id,
        chargeId: a.chargeId,
        amountMinor: -a.amountMinor,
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
  payment.status = "cancelled";
  payment.cancelReason = parsed.data.reason;
  payment.cancelledBy = ctx.actorId;
  payment.cancelledAt = ctx.now;
  payment.updatedAt = ctx.now;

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
