/**
 * What runs after anything that changes a family's net (04-transactions
 * §0.6): move what a charge holds above its net to the siblings' charges
 * (`settleFamily`), and the withdrawal waiver. Both on the shared pure rules,
 * inside the caller's transaction and under the family's lock.
 */
import { sql } from "kysely";
import { balanceOfCharge, netOfCharge, planFamilySettlement, unallocatedCredit } from "@/shared/finance";
import { WITHDRAWAL_WAIVER_REASON } from "@/shared/lifecycle";
import type { CurrencyCode, Enrollment, FeeItemKind, Id } from "@/shared/schemas";
import type { Tx } from "../../db";
import { writeAudit } from "../audit";
import type { Ctx } from "../setup/common";
import { chargeOf, familyLedger, financePolicyOf } from "./common";
import { familyMoney, writeAllocations } from "./money";

export const REALLOCATION_REASON = "إعادة حساب المدفوع بعد خصم أو إلغاء";
export const CREDIT_REASON = "استخدام رصيد ولي الأمر على رسوم جديدة";

/** The student number and fee kind that order a family's charges for allocation. */
export async function allocationKeys(tx: Tx | Ctx["db"], familyId: Id): Promise<Map<Id, { studentNumber: string | null; feeKind: FeeItemKind | null }>> {
  const r = await sql<{ id: Id; studentNumber: string | null; feeKind: FeeItemKind | null }>`
    select c.id, s.student_number as "studentNumber", f.kind as "feeKind"
    from charges c left join students s on s.id = c.student_id left join fee_items f on f.id = c.fee_item_id
    where c.family_account_id = ${familyId}`.execute(tx);
  return new Map(r.rows.map((x) => [x.id, { studentNumber: x.studentNumber, feeKind: x.feeKind }]));
}

export async function settleFamily(tx: Tx, ctx: Ctx, familyId: Id, currency: CurrencyCode): Promise<void> {
  const { charges: all, adjustments } = await familyLedger(tx, familyId);
  const charges = all.filter((c) => c.currency === currency);
  const ids = new Set(charges.map((c) => c.id));
  const money = await familyMoney(tx, familyId);
  const payments = money.payments.filter((p) => p.currency === currency);
  const approved = new Set(payments.map((p) => p.id));
  const keys = await allocationKeys(tx, familyId);
  const plan = planFamilySettlement({
    charges: charges.map((c) => ({
      chargeId: c.id,
      kind: c.kind,
      chargedOn: c.chargedOn,
      studentNumber: keys.get(c.id)?.studentNumber ?? null,
      feeKind: keys.get(c.id)?.feeKind ?? null,
      netMinor: netOfCharge(c, adjustments),
    })),
    allocations: money.allocations.filter((a) => approved.has(a.paymentId) && ids.has(a.chargeId)),
    payments: payments.map((p) => ({ id: p.id, receivedOn: p.receivedOn, amountMinor: p.heldMinor })),
    refundPolicy: (await financePolicyOf(tx)).refundPolicy,
  });
  if (plan.reversals.length === 0 && plan.allocations.length === 0) return;

  const stamp = { createdBy: ctx.actor.userId, createdAt: ctx.now };
  const rowIds = await writeAllocations(tx, [
    ...plan.reversals.map((r) => ({ paymentId: r.paymentId, chargeId: r.chargeId, amountMinor: -r.amountMinor, reversesAllocationId: r.allocationId, ...stamp })),
    ...plan.allocations.map((a) => ({ paymentId: a.paymentId, chargeId: a.chargeId, amountMinor: a.amountMinor, reversesAllocationId: null, ...stamp })),
  ]);
  const moved = plan.reversals.length > 0;
  await writeAudit(tx, {
    actorId: ctx.actor.userId,
    action: moved ? "finance.reallocate" : "finance.credit_applied",
    entityType: "family_account",
    entityId: familyId,
    after: { currency, reversals: plan.reversals, allocations: plan.allocations, excessMinor: plan.excessMinor, rowIds },
    reason: moved ? REALLOCATION_REASON : CREDIT_REASON,
    requestId: ctx.requestId,
  });
}

/** Unallocated money of the family's approved payments, per currency. */
export async function creditOf(tx: Tx | Ctx["db"], familyId: Id): Promise<Map<CurrencyCode, number>> {
  const money = await familyMoney(tx, familyId);
  return unallocatedCredit(money.payments, money.allocations);
}

/** The child's active charges of a year, in any family (the payer may have changed). */
export async function studentYearCharges(q: Tx | Ctx["db"], studentId: Id, academicYearId: Id) {
  const r = await q
    .selectFrom("charges")
    .selectAll()
    .where("studentId", "=", studentId)
    .where("academicYearId", "=", academicYearId)
    .where("lifecycle", "=", "active")
    .orderBy("createdAt")
    .orderBy("id")
    .execute();
  return r.map(chargeOf);
}

/** Under waive_unpaid: an automatic waiver for what is left on each of the child's charges. */
export async function applyWithdrawalWaiver(
  tx: Tx,
  ctx: Ctx,
  enrollment: Pick<Enrollment, "id" | "studentId" | "academicYearId" | "branchId">,
) {
  const byCurrency = new Map<CurrencyCode, number>();
  for (const charge of await studentYearCharges(tx, enrollment.studentId, enrollment.academicYearId)) {
    const { adjustments, allocations } = await familyLedger(tx, charge.familyAccountId);
    const remaining = balanceOfCharge(charge, adjustments, allocations);
    if (remaining <= 0) continue;
    await tx
      .insertInto("chargeAdjustments")
      .values({
        chargeId: charge.id,
        kind: "withdrawal_waiver",
        amountMinor: -remaining,
        inputMode: "amount",
        percent: null,
        presetId: null,
        reason: WITHDRAWAL_WAIVER_REASON,
        approvedBy: ctx.actor.userId,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
      })
      .execute();
    byCurrency.set(charge.currency, (byCurrency.get(charge.currency) ?? 0) + remaining);
  }
  const waived = [...byCurrency].map(([currency, amountMinor]) => ({ currency, amountMinor }));
  if (waived.length > 0)
    await writeAudit(tx, {
      actorId: ctx.actor.userId,
      action: "charge.adjust",
      entityType: "enrollment",
      entityId: enrollment.id,
      branchId: enrollment.branchId,
      after: { kind: "withdrawal_waiver", waived },
      reason: WITHDRAWAL_WAIVER_REASON,
      requestId: ctx.requestId,
    });
  return { waived };
}

/** The distinct (family, currency) pairs of the child's charges: each one is settled. */
export async function settleStudentYear(tx: Tx, ctx: Ctx, studentId: Id, academicYearId: Id): Promise<void> {
  const pairs = new Map<string, { familyId: Id; currency: CurrencyCode }>();
  for (const c of await studentYearCharges(tx, studentId, academicYearId))
    pairs.set(`${c.familyAccountId}|${c.currency}`, { familyId: c.familyAccountId, currency: c.currency });
  for (const p of pairs.values()) await settleFamily(tx, ctx, p.familyId, p.currency);
}
