import type {
  AccountStanding,
  AccountSummary,
  ChargeAdjustment,
  ChargeStatus,
  CurrencyCode,
  Id,
  IsoDate,
  Money,
  PaymentAllocation,
  StudentCharge,
} from "./schemas";
import { CurrencyMismatchError, money } from "./money";

type ChargeLike = Pick<
  StudentCharge,
  "id" | "amountMinor" | "currency" | "dueDate" | "lifecycle"
>;
type AdjustmentLike = Pick<ChargeAdjustment, "chargeId" | "amountMinor">;
type AllocationLike = Pick<PaymentAllocation, "chargeId" | "amountMinor">;

const forCharge = <T extends { chargeId: Id }>(rows: readonly T[], id: Id) =>
  rows.filter((r) => r.chargeId === id);

const total = (rows: readonly { amountMinor: number }[]) =>
  rows.reduce((s, r) => s + r.amountMinor, 0);

/**
 * A stored state the rules should have made impossible (e.g. a credit
 * balance). Thrown instead of clamping, so bad data never hides silently.
 */
export class FinanceInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinanceInvariantError";
  }
}

function invariant(condition: boolean, message: string): asserts condition {
  if (!condition) throw new FinanceInvariantError(message);
}

/** Gross + adjustments (discounts negative, late fees positive). */
export function netOfCharge(
  charge: ChargeLike,
  adjustments: readonly AdjustmentLike[],
): Money {
  if (charge.lifecycle === "cancelled") return money(0, charge.currency);
  const net = charge.amountMinor + total(forCharge(adjustments, charge.id));
  invariant(net >= 0, `صافي القسط ${charge.id} سالب (${net})`);
  return money(net, charge.currency);
}

/** Sum of allocations, including negative reversal rows. */
export function paidOnCharge(
  charge: ChargeLike,
  allocations: readonly AllocationLike[],
): Money {
  return money(total(forCharge(allocations, charge.id)), charge.currency);
}

/**
 * What is still owed on the charge. There is no credit balance (DEC-010):
 * paid > net means a guard was bypassed, so it throws instead of hiding it.
 */
export function balanceOfCharge(
  charge: ChargeLike,
  adjustments: readonly AdjustmentLike[],
  allocations: readonly AllocationLike[],
): Money {
  const net = netOfCharge(charge, adjustments).amountMinor;
  const paid = paidOnCharge(charge, allocations).amountMinor;
  invariant(paid >= 0, `المدفوع على القسط ${charge.id} سالب (${paid})`);
  invariant(
    paid <= net,
    `المدفوع على القسط ${charge.id} (${paid}) يتجاوز صافيه (${net}); لا رصيد دائن`,
  );
  return money(net - paid, charge.currency);
}

/* ---------- guards (DEC-010: no credit balance) ---------- */

export const ADJUSTMENT_EXCEEDS_REMAINING =
  "الخصم يتجاوز المتبقي على القسط؛ ألغِ السند أولاً أو خفّض الخصم";

/**
 * Throws if adding `amountMinor` (negative = discount) to the charge would
 * push its net below what was actually paid, or below zero.
 * `allocations` are the effective ones (approved/cancelled payments, with
 * reversals); drafts are re-checked when approved.
 */
export function validateAdjustment(
  charge: ChargeLike,
  adjustments: readonly AdjustmentLike[],
  allocations: readonly AllocationLike[],
  amountMinor: number,
): void {
  if (charge.lifecycle === "cancelled") throw new Error("لا يُعدَّل قسط ملغى");
  if (!Number.isInteger(amountMinor) || amountMinor === 0)
    throw new Error("مبلغ التعديل يجب أن يكون عدداً صحيحاً غير صفري");
  const net = netOfCharge(charge, adjustments).amountMinor + amountMinor;
  const paid = paidOnCharge(charge, allocations).amountMinor;
  if (net < paid || net < 0) throw new Error(ADJUSTMENT_EXCEEDS_REMAINING);
}

export const CHARGE_HAS_ALLOCATIONS =
  "لا يُلغى قسط عليه توزيعات فعالة؛ ألغِ السند أولاً";

/** A charge can be cancelled only when nothing is effectively paid on it. */
export function validateChargeCancellation(
  charge: ChargeLike,
  allocations: readonly AllocationLike[],
): void {
  if (charge.lifecycle === "cancelled") throw new Error("القسط ملغى مسبقاً");
  if (paidOnCharge(charge, allocations).amountMinor !== 0)
    throw new Error(CHARGE_HAS_ALLOCATIONS);
}

/**
 * paid: nothing left (including a fully discounted charge).
 * overdue: something left and dueDate < asOf, even if partly paid.
 * partial: something paid, something left, not yet due.
 * due: nothing paid, not yet overdue.
 */
export function deriveChargeStatus(
  charge: ChargeLike,
  adjustments: readonly AdjustmentLike[],
  allocations: readonly AllocationLike[],
  asOf: IsoDate,
): ChargeStatus {
  if (charge.lifecycle === "cancelled") return "cancelled";
  const balance = balanceOfCharge(charge, adjustments, allocations).amountMinor;
  if (balance === 0) return "paid";
  if (charge.dueDate < asOf) return "overdue";
  return paidOnCharge(charge, allocations).amountMinor > 0 ? "partial" : "due";
}

/** One summary per currency; amounts in different currencies are never summed. */
export function studentAccountSummary(
  charges: readonly ChargeLike[],
  adjustments: readonly AdjustmentLike[],
  allocations: readonly AllocationLike[],
  asOf: IsoDate,
): AccountSummary[] {
  const byCurrency = new Map<CurrencyCode, AccountSummary>();
  for (const charge of charges) {
    if (charge.lifecycle === "cancelled") continue;
    const s = byCurrency.get(charge.currency) ?? emptySummary(charge.currency);
    const adj = forCharge(adjustments, charge.id);
    const discount = -total(adj.filter((a) => a.amountMinor < 0));
    const surcharge = total(adj.filter((a) => a.amountMinor > 0));
    const net = netOfCharge(charge, adjustments).amountMinor;
    const paid = paidOnCharge(charge, allocations).amountMinor;
    const remaining = balanceOfCharge(
      charge,
      adjustments,
      allocations,
    ).amountMinor;

    s.grossMinor += charge.amountMinor;
    s.discountMinor += discount;
    s.surchargeMinor += surcharge;
    s.netMinor += net;
    s.paidMinor += paid;
    s.remainingMinor += remaining;
    if (remaining > 0 && charge.dueDate < asOf) s.overdueMinor += remaining;
    byCurrency.set(charge.currency, s);
  }
  return [...byCurrency.values()].sort((a, b) =>
    a.currency.localeCompare(b.currency),
  );
}

export function accountStanding(
  statuses: readonly ChargeStatus[],
): AccountStanding {
  if (statuses.includes("overdue")) return "overdue";
  if (statuses.includes("partial")) return "partial";
  if (statuses.includes("due")) return "due";
  return "clear";
}

const emptySummary = (currency: CurrencyCode): AccountSummary => ({
  currency,
  grossMinor: 0,
  discountMinor: 0,
  surchargeMinor: 0,
  netMinor: 0,
  paidMinor: 0,
  remainingMinor: 0,
  overdueMinor: 0,
});

/* ---------- allocation ---------- */

export type OpenCharge = {
  chargeId: Id;
  dueDate: IsoDate;
  currency: CurrencyCode;
  balanceMinor: number;
  cancelled: boolean;
};

export function openChargesOf(
  charges: readonly ChargeLike[],
  adjustments: readonly AdjustmentLike[],
  allocations: readonly AllocationLike[],
): OpenCharge[] {
  return charges.map((c) => ({
    chargeId: c.id,
    dueDate: c.dueDate,
    currency: c.currency,
    balanceMinor: balanceOfCharge(c, adjustments, allocations).amountMinor,
    cancelled: c.lifecycle === "cancelled",
  }));
}

export type AllocationSuggestion = {
  allocations: { chargeId: Id; amountMinor: number }[];
  /** Left over after every eligible charge is covered. */
  unallocated: Money;
};

/**
 * Oldest due date first (ties by chargeId for determinism). Only charges in
 * the payment's currency with a positive balance; cancelled charges skipped.
 * Never allocates more than `amount`.
 */
export function suggestAllocation(
  amount: Money,
  charges: readonly OpenCharge[],
): AllocationSuggestion {
  if (amount.amountMinor < 0) throw new RangeError("مبلغ الدفعة لا يكون سالباً");
  let left = amount.amountMinor;
  const allocations: AllocationSuggestion["allocations"] = [];
  const eligible = charges
    .filter(
      (c) =>
        !c.cancelled && c.balanceMinor > 0 && c.currency === amount.currency,
    )
    .sort((a, b) =>
      a.dueDate === b.dueDate
        ? a.chargeId.localeCompare(b.chargeId)
        : a.dueDate.localeCompare(b.dueDate),
    );
  for (const c of eligible) {
    if (left === 0) break;
    const take = Math.min(left, c.balanceMinor);
    allocations.push({ chargeId: c.chargeId, amountMinor: take });
    left -= take;
  }
  return { allocations, unallocated: money(left, amount.currency) };
}

/** Throws if a manual allocation over-applies the payment or a charge. */
export function validateAllocation(
  amount: Money,
  requested: readonly { chargeId: Id; amountMinor: number }[],
  charges: readonly OpenCharge[],
): void {
  let used = 0;
  const seen = new Set<Id>();
  for (const r of requested) {
    if (seen.has(r.chargeId))
      throw new Error("لا يجوز توزيع الدفعة على القسط نفسه مرتين");
    seen.add(r.chargeId);
    const c = charges.find((x) => x.chargeId === r.chargeId);
    if (!c || c.cancelled) throw new Error("القسط غير موجود أو ملغى");
    if (c.currency !== amount.currency)
      throw new CurrencyMismatchError(c.currency, amount.currency);
    if (r.amountMinor <= 0 || r.amountMinor > c.balanceMinor) {
      throw new Error("المبلغ الموزع يتجاوز المتبقي على القسط");
    }
    used += r.amountMinor;
  }
  if (used > amount.amountMinor)
    throw new Error("مجموع التوزيع يتجاوز مبلغ الدفعة");
}
