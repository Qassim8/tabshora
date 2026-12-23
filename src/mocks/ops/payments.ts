import {
  CancelPaymentInput,
  CreatePaymentInput,
  RefundPaymentInput,
  type CashMovement,
  type Id,
  type Payment,
  type PaymentAllocation,
  type PaymentLine,
  type PaymentRefund,
  type RateSnapshot,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import {
  BANKAK_CURRENCY,
  cashboxAccepts,
  normalizeBankakRef,
  parseBankakRate,
} from "@/shared/bankak";
import { allocatePayment } from "@/shared/finance";
import {
  NO_YEAR_FOR_RECEIPT,
  counterKey,
  formatReceiptNumber,
  receiptYearOf,
} from "@/shared/receiptNumber";
import { formatMoney, money } from "@/shared/money";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import {
  familyOrThrow,
  openChargesOf,
  paymentAmountMinor,
  paymentHeldMinor,
  paymentRefundedMinor,
  settleFamily,
} from "./family";
import { findRate } from "./queries";
import { assertCashDateOpen, paymentDayClosed } from "./cash";
import { buildReceiptSnapshot, randomToken } from "./receipts";

/**
 * «خصم من الراتب» is offered to a family with a staff-child discount, or to
 * everyone when the finance policy says so.
 */
export function payrollDeductionAllowed(db: MockDb, familyId: Id): boolean {
  if (db.school.financePolicy.payrollDeductionForAll) return true;
  const charges = new Set(
    db.charges
      .filter((c) => c.familyAccountId === familyId && c.lifecycle === "active")
      .map((c) => c.id),
  );
  return db.chargeAdjustments.some(
    (a) => a.kind === "staff_child" && charges.has(a.chargeId),
  );
}

/**
 * The receipt that already holds this Bankak operation number, if any: a
 * number is paid once in the whole school. A cancelled receipt frees it, so
 * the corrected receipt can use it again.
 */
export function bankakRefTakenBy(
  db: MockDb,
  reference: string,
): Payment | null {
  const wanted = normalizeBankakRef(reference);
  if (wanted === "") return null;
  for (const l of db.paymentLines) {
    if (l.method !== "bankak_sdg" || l.reference === null) continue;
    if (normalizeBankakRef(l.reference) !== wanted) continue;
    const p = db.payments.find((x) => x.id === l.paymentId);
    if (p && p.status !== "cancelled") return p;
  }
  return null;
}

/** Bankak's own rules, before anything is saved (DEC-032). */
function checkBankakLines(
  db: MockDb,
  lines: CreatePaymentInput["lines"],
): void {
  const bankak = lines.filter((l) => l.method === "bankak_sdg");
  if (lines.some((l) => l.method !== "bankak_sdg" && l.foreign != null))
    throw validation("المبلغ بالجنيه لتحويل بنكك فقط");
  if (bankak.length === 0) return;
  if (lines.length > 1)
    throw validation("تحويل بنكك يُستلم وحده؛ سجّل الباقي في إيصال آخر");
  for (const l of bankak) {
    const f = l.foreign ?? null;
    if (f === null || f.currency !== BANKAK_CURRENCY)
      throw validation("اكتب المبلغ بالجنيه وسعر التحويل");
    if (parseBankakRate(f.rate) === null)
      throw validation("سعر التحويل غير صالح؛ اكتب عدداً أكبر من صفر");
    if (normalizeBankakRef(l.reference ?? "") === "")
      throw validation("اكتب رقم عملية بنكك");
    const taken = bankakRefTakenBy(db, l.reference ?? "");
    if (taken)
      throw conflict(
        `رقم عملية بنكك هذا مسجَّل في الإيصال ${taken.number ?? "(مسودة)"}؛ تأكد أن التحويل لم يُسجَّل من قبل`,
      );
  }
}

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
  if (input.receivedOn > ctx.today)
    throw validation("لا يُسجَّل إيصال بتاريخ بعد اليوم");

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
  checkBankakLines(db, input.lines);
  for (const l of input.lines) {
    if (!cashboxAccepts(cashbox.methods, l.method))
      throw validation("طريقة الدفع غير مقبولة في هذا الصندوق");
    if (
      l.attachmentId !== null &&
      // One this user uploaded, so nobody attaches another's file to read it.
      !db.attachments.some((a) => a.id === l.attachmentId && a.createdBy === ctx.actorId)
    )
      throw validation("صورة الإشعار غير موجودة؛ أرفقها من جديد");
  }
  // Cash cannot land on a closed day (DEC-030); transfers are not counted.
  if (input.lines.some((l) => l.method === "cash"))
    assertCashDateOpen(ctx, cashbox.id, input.receivedOn);
  if (
    input.lines.some((l) => l.method === "payroll_deduction") &&
    !payrollDeductionAllowed(db, family.id)
  )
    throw validation(
      "الخصم من الراتب لأبناء الموظفين فقط؛ اختر طريقة دفع أخرى",
    );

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
    verificationToken: null,
    receipt: null,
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
      reference:
        l.method === "bankak_sdg"
          ? normalizeBankakRef(l.reference ?? "")
          : l.reference || null,
      attachmentId: l.attachmentId,
      foreign: l.foreign
        ? {
            ...l.foreign,
            rate: parseBankakRate(l.foreign.rate) ?? l.foreign.rate,
          }
        : null,
    });
    // The next Bankak payment starts from this rate (DEC-032).
    if (l.foreign) {
      const rate = parseBankakRate(l.foreign.rate);
      if (rate !== null) db.school.financePolicy.lastBankakRate = rate;
    }
  }
  writeAudit(ctx, {
    action: "payment.create",
    entityType: "payment",
    entityId: payment.id,
    branchId,
    after: payment,
  });
  // Dated before today: allowed with payments:backdate (checked by the
  // service) and always written down.
  if (input.receivedOn < ctx.today)
    writeAudit(ctx, {
      action: "payment.backdate",
      entityType: "payment",
      entityId: payment.id,
      branchId,
      before: { today: ctx.today },
      after: { receivedOn: input.receivedOn },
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

/** Draft -> approved. Assigns the next number of the (branch, school year) counter. */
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

  const lines = db.paymentLines.filter((l) => l.paymentId === payment.id);
  if (lines.some((l) => l.method === "cash"))
    assertCashDateOpen(ctx, payment.cashboxId, payment.receivedOn);

  const before = { ...payment };
  const branch = db.branches.find((b) => b.id === payment.branchId);
  if (!branch) throw notFound("الفرع");
  // DEC-039: numbered by (branch, school year of the receipt's date).
  const year = receiptYearOf(db.academicYears, payment.receivedOn);
  if (!year) throw conflict(NO_YEAR_FOR_RECEIPT);
  const key = counterKey(branch.id, year.id);
  const seq = (db.paymentSequences[key] ?? 0) + 1;
  db.paymentSequences[key] = seq;

  payment.number = formatReceiptNumber(branch.code, year, seq);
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

  for (const line of lines) {
    const movement: CashMovement = {
      id: ctx.newId(),
      cashboxId: payment.cashboxId,
      branchId: payment.branchId,
      direction: "in",
      kind: "payment",
      method: line.method,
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
  payment.verificationToken = ctx.newToken?.() ?? randomToken();
  payment.receipt = buildReceiptSnapshot(db, payment, ctx.actorId, ctx.today);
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
  if (paymentRefundedMinor(db, payment.id) > 0)
    throw conflict("لا يُلغى إيصال سُجّل عليه استرداد");

  const before = { ...payment };
  // Read before the status changes: a closed day's receipt is written down
  // apart, so oversight can tell it from an ordinary cancellation (DEC-031).
  const afterClosing = paymentDayClosed(db, payment);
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
    // The cash goes back today, the current open day: a closed day (the
    // receipt's own included) never changes (DEC-030).
    if (movements.some((m) => m.method === "cash"))
      assertCashDateOpen(ctx, payment.cashboxId, ctx.today);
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
    action: afterClosing ? "payment.cancel_after_closing" : "payment.cancel",
    entityType: "payment",
    entityId: payment.id,
    branchId: payment.branchId,
    before,
    after: payment,
    reason: parsed.data.reason,
  });
  return payment;
}

/**
 * Gives money back from an approved receipt (refundPolicy = manual only):
 * first what the receipt holds unused, then what it paid on charges, newest
 * first, so the family owes that again. Nothing is edited: a refund row,
 * reversal rows and a cash movement out, with the reason in the audit log.
 * Fully refunded = status «مسترد».
 */
export function refundPayment(
  ctx: OpContext,
  paymentId: Id,
  raw: RefundPaymentInput,
): PaymentRefund {
  const parsed = RefundPaymentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("راجع مبلغ الاسترداد وسببه", parsed.error.issues);
  const { amountMinor, reason } = parsed.data;
  const { db } = ctx;
  if (db.school.financePolicy.refundPolicy !== "manual")
    throw conflict("الاسترداد غير مفعّل في سياسات المالية");
  const payment = db.payments.find((p) => p.id === paymentId);
  if (!payment) throw notFound("الإيصال");
  if (payment.status !== "approved")
    throw conflict("لا يُسترد إلا من إيصال مدفوع غير ملغى");
  const held = paymentHeldMinor(db, payment.id);
  if (amountMinor > held)
    throw validation(
      `المبلغ أكبر مما بقي من الإيصال (${formatMoney(money(held, payment.currency))})`,
    );

  // Cash when the receipt had cash, else the way it was paid; it goes out
  // today, the current open day (DEC-030).
  const paidBy = db.paymentLines
    .filter((l) => l.paymentId === payment.id)
    .map((l) => l.method);
  const method = paidBy.includes("cash") ? "cash" : (paidBy[0] ?? "cash");
  if (method === "cash") assertCashDateOpen(ctx, payment.cashboxId, ctx.today);

  const mine = db.paymentAllocations.filter((a) => a.paymentId === payment.id);
  const live = mine
    .filter((a) => a.reversesAllocationId === null)
    .map((a) => ({
      row: a,
      left:
        a.amountMinor +
        mine
          .filter((x) => x.reversesAllocationId === a.id)
          .reduce((s, x) => s + x.amountMinor, 0),
    }))
    .filter((x) => x.left > 0);
  const used = live.reduce((s, x) => s + x.left, 0);
  let toReverse = Math.max(0, amountMinor - (held - used));
  for (const { row, left } of [...live].reverse()) {
    if (toReverse <= 0) break;
    const take = Math.min(left, toReverse);
    toReverse -= take;
    db.paymentAllocations.push({
      id: ctx.newId(),
      paymentId: payment.id,
      chargeId: row.chargeId,
      amountMinor: -take,
      reversesAllocationId: row.id,
      createdBy: ctx.actorId,
      createdAt: ctx.now,
    });
  }

  const refund: PaymentRefund = {
    id: ctx.newId(),
    paymentId: payment.id,
    amountMinor,
    currency: payment.currency,
    method,
    reason,
    refundedOn: ctx.today,
    createdBy: ctx.actorId,
    createdAt: ctx.now,
  };
  db.paymentRefunds.push(refund);
  db.cashMovements.push({
    id: ctx.newId(),
    cashboxId: payment.cashboxId,
    branchId: payment.branchId,
    direction: "out",
    kind: "refund",
    method,
    amountMinor,
    currency: payment.currency,
    sourceType: "payment",
    sourceId: payment.id,
    occurredOn: ctx.today,
    reversesMovementId: null,
    createdBy: ctx.actorId,
    createdAt: ctx.now,
  });
  const before = { ...payment };
  if (amountMinor === held) {
    payment.status = "refunded";
    payment.updatedAt = ctx.now;
  }
  writeAudit(ctx, {
    action: "payment.refund",
    entityType: "payment",
    entityId: payment.id,
    branchId: payment.branchId,
    before,
    after: { ...payment, refund },
    reason,
  });
  return refund;
}
