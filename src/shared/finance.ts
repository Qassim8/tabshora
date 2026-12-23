/**
 * Pure finance rules of the family account model (DEC-024..027).
 * Charges are per student, the balance is per family: a payment is spread
 * over the family's charges automatically, and timing comes from an optional
 * cumulative schedule. No I/O here; every function is deterministic.
 */
import type {
  AccountStanding,
  AccountSummary,
  Charge,
  ChargeAdjustment,
  ChargeStatus,
  CurrencyCode,
  DiscountPreset,
  FeeItemKind,
  Id,
  IsoDate,
  IsoDateTime,
  PaymentMethod,
  RefundPolicy,
  ScheduleLine,
  ScheduleMode,
  SiblingOrderBy,
} from "./schemas";
import { DiscountKind } from "./schemas";
import { validation } from "./errors";

/* ---------- inputs ---------- */

export type ChargeLike = Pick<
  Charge,
  "id" | "amountMinor" | "currency" | "lifecycle" | "kind" | "chargedOn"
> & { academicYearId?: Id };
export type AdjustmentLike = Pick<ChargeAdjustment, "chargeId" | "amountMinor"> &
  Partial<Pick<ChargeAdjustment, "reversesAdjustmentId">>;
/** An effective allocation row; `receivedOn` is its payment's date. */
export type AllocationLike = {
  chargeId: Id;
  amountMinor: number;
  receivedOn?: IsoDate;
};

const forCharge = <T extends { chargeId: Id }>(rows: readonly T[], id: Id) =>
  rows.filter((r) => r.chargeId === id);

const total = (rows: readonly { amountMinor: number }[]) =>
  rows.reduce((s, r) => s + r.amountMinor, 0);

/**
 * A stored state the rules should have made impossible (e.g. more paid on a
 * charge than its net). Thrown instead of clamping, so bad data never hides.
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

/* ---------- a family's ledger ---------- */

/** A family's charges, their adjustments and their effective allocation rows. */
export type FamilyLedger = {
  charges: readonly ChargeLike[];
  adjustments: readonly AdjustmentLike[];
  allocations: readonly AllocationLike[];
};

/** Net and paid of a family's charges in one currency (all years). */
export function familyNetPaid(
  ledger: FamilyLedger,
  currency: CurrencyCode,
): { netMinor: number; paidMinor: number } {
  let net = 0;
  let paid = 0;
  for (const c of ledger.charges) {
    if (c.currency !== currency) continue;
    net += netOfCharge(c, ledger.adjustments);
    paid += paidOnCharge(c, ledger.allocations);
  }
  return { netMinor: net, paidMinor: paid };
}

/**
 * Net and paid of one school year's charges in one currency. With `asOf`,
 * only allocations whose payment was received on or before it count (rows
 * without a date always count).
 */
export function yearNetPaid(
  ledger: FamilyLedger,
  academicYearId: Id,
  currency: CurrencyCode,
  asOf?: IsoDate,
): { netMinor: number; paidMinor: number } {
  let net = 0;
  let paid = 0;
  for (const c of ledger.charges) {
    if (c.currency !== currency || c.academicYearId !== academicYearId)
      continue;
    net += netOfCharge(c, ledger.adjustments);
    paid += ledger.allocations
      .filter(
        (a) =>
          a.chargeId === c.id &&
          (asOf === undefined ||
            a.receivedOn === undefined ||
            a.receivedOn <= asOf),
      )
      .reduce((s, a) => s + a.amountMinor, 0);
  }
  return { netMinor: net, paidMinor: paid };
}

/* ---------- one charge ---------- */

/** What payer changes moved away from the charge (0 or negative). */
export const transferredOf = (
  chargeId: Id,
  adjustments: readonly { chargeId: Id; kind: string; amountMinor: number }[],
): number =>
  total(forCharge(adjustments, chargeId).filter((a) => a.kind === "payer_transfer"));

/**
 * The live charges of one student, fee type, year and currency (DEC-044):
 * `own`, the current payer's newest one, is what the fees step edits; the
 * others were billed before a payer change and are `frozen` at what a transfer
 * left on them. The amount in the fees step is the two together.
 */
export function feeParts<
  T extends { id: Id; familyAccountId: Id; createdAt: string; amountMinor: number },
>(
  matches: readonly T[],
  familyId: Id | null,
  adjustments: readonly { chargeId: Id; kind: string; amountMinor: number }[],
): {
  own: T | undefined;
  /** The newest of the others: what a new charge for the difference comes from. */
  previous: T | undefined;
  ownMinor: number;
  frozenMinor: number;
} {
  const newest = [...matches].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const own = newest.find((c) => c.familyAccountId === familyId);
  const others = newest.filter((c) => c !== own);
  const billed = (c: T) => c.amountMinor + transferredOf(c.id, adjustments);
  return {
    own,
    previous: others[0],
    ownMinor: own ? billed(own) : 0,
    frozenMinor: others.reduce((s, c) => s + billed(c), 0),
  };
}

export const belowFrozenMessage = (feeName: string, frozen: string) =>
  `مبلغ «${feeName}» أقل من المسجّل قبل تغيير ولي الأمر الدافع (${frozen})؛ اكتب ${frozen} أو أكثر`;
export const nothingLeftOnPayerMessage = (feeName: string) =>
  `هذا المبلغ لا يُبقي شيئاً من «${feeName}» على ولي الأمر الحالي؛ ألغِ رسومه من صفحته بدلاً من ذلك`;
export const FROZEN_CHARGE_MESSAGE =
  "هذه الرسوم على ولي أمر سابق ولا تتغيّر؛ عدّل رسوم ولي الأمر الدافع الحالي";

/* ---------- cancelled discounts (DEC-044) ---------- */

export const NOT_A_DISCOUNT_MESSAGE = "لا يُلغى إلا خصم منحه مستخدم";
export const DISCOUNT_CANCELLED_MESSAGE = "الخصم ملغى من قبل";

/** Without the cancelled discounts and the rows that cancelled them. */
export function liveAdjustments<T extends { id: Id; reversesAdjustmentId: Id | null }>(
  adjustments: readonly T[],
): T[] {
  const gone = new Set(adjustments.map((a) => a.reversesAdjustmentId));
  return adjustments.filter((a) => a.reversesAdjustmentId === null && !gone.has(a.id));
}

/** A discount someone granted: not a waiver, a transfer, a late fee or a reversal. */
export const isGrantedDiscount = (a: {
  kind: string;
  amountMinor: number;
  reversesAdjustmentId: Id | null;
}): boolean =>
  DiscountKind.safeParse(a.kind).success && a.amountMinor < 0 && a.reversesAdjustmentId === null;

/** Gross + adjustments (discounts negative, late fees positive); 0 when cancelled. */

export function netOfCharge(
  charge: ChargeLike,
  adjustments: readonly AdjustmentLike[],
): number {
  if (charge.lifecycle === "cancelled") return 0;
  const net = charge.amountMinor + total(forCharge(adjustments, charge.id));
  invariant(net >= 0, `صافي البند ${charge.id} سالب (${net})`);
  return net;
}

/** Sum of allocations on the charge, reversal rows included. */
export function paidOnCharge(
  charge: Pick<ChargeLike, "id">,
  allocations: readonly AllocationLike[],
): number {
  return total(forCharge(allocations, charge.id));
}

/**
 * What is still owed on the charge. Paid > net means a guard was bypassed
 * (the excess should have moved to a sibling's charge), so it throws.
 */
export function balanceOfCharge(
  charge: ChargeLike,
  adjustments: readonly AdjustmentLike[],
  allocations: readonly AllocationLike[],
): number {
  const net = netOfCharge(charge, adjustments);
  const paid = paidOnCharge(charge, allocations);
  invariant(paid >= 0, `المدفوع على البند ${charge.id} سالب (${paid})`);
  invariant(
    paid <= net,
    `المدفوع على البند ${charge.id} (${paid}) يتجاوز صافيه (${net})`,
  );
  return net - paid;
}

export function chargeStatus(
  charge: ChargeLike,
  adjustments: readonly AdjustmentLike[],
  allocations: readonly AllocationLike[],
): ChargeStatus {
  if (charge.lifecycle === "cancelled") return "cancelled";
  const balance = balanceOfCharge(charge, adjustments, allocations);
  if (balance === 0) return "paid";
  return paidOnCharge(charge, allocations) > 0 ? "partial" : "unpaid";
}

/* ---------- percent discounts ---------- */

/**
 * Percent of a gross amount in minor units, rounded half-up (open decision
 * §20). Integer math on basis points: 12.5% of 333 = 41.625 -> 42.
 */
export function percentOf(grossMinor: number, percent: number): number {
  if (!Number.isInteger(grossMinor) || grossMinor < 0)
    throw new RangeError("المبلغ يجب أن يكون عدداً صحيحاً موجباً");
  const bp = BigInt(Math.round(percent * 100));
  const n = BigInt(grossMinor) * bp;
  return Number((n + 5000n) / 10000n);
}

/* ---------- guards (DEC-010 amended by DEC-027) ---------- */

export const ADJUSTMENT_EXCEEDS_NET =
  "الخصم أكبر من المطلوب في هذه الرسوم؛ اكتب خصماً أصغر";
export const ADJUSTMENT_EXCEEDS_FAMILY_PAID =
  "بعد هذا الخصم يصير المطلوب من ولي الأمر أقل مما دفعه؛ اكتب خصماً أصغر أو ألغِ إيصالاً أولاً";
export const CANCEL_EXCEEDS_FAMILY_PAID =
  "إلغاء هذه الرسوم يجعل المطلوب من ولي الأمر أقل مما دفعه؛ ألغِ إيصالاً أولاً";
export const PAYMENT_EXCEEDS_BALANCE =
  "المبلغ أكبر من المتبقي على ولي الأمر؛ اكتب مبلغاً لا يزيد على المتبقي";

/** An excess over the family's net may exist (credit or a pending refund). */
export const allowsExcess = (policy: RefundPolicy) => policy !== "none";

export type AdjustmentCheck = {
  /** Current net of the charge. */
  chargeNetMinor: number;
  /** Family net and paid in the charge's currency, before the change. */
  familyNetMinor: number;
  familyPaidMinor: number;
  /** Negative = discount. */
  amountMinor: number;
  refundPolicy: RefundPolicy;
};

/**
 * A discount may not take the charge below zero. What was already paid on
 * the charge moves to the siblings' charges, so the limit on paid money is
 * checked on the whole family: under refundPolicy "none" the family's net
 * may not fall below what it paid.
 */
export function validateAdjustment(c: AdjustmentCheck): void {
  if (!Number.isInteger(c.amountMinor) || c.amountMinor === 0)
    throw new Error("مبلغ التعديل يجب أن يكون عدداً صحيحاً غير صفري");
  if (c.chargeNetMinor + c.amountMinor < 0)
    throw new Error(ADJUSTMENT_EXCEEDS_NET);
  if (
    !allowsExcess(c.refundPolicy) &&
    c.familyNetMinor + c.amountMinor < c.familyPaidMinor
  )
    throw new Error(ADJUSTMENT_EXCEEDS_FAMILY_PAID);
}

/** Cancelling removes the charge's whole net from the family's net. */
export function validateChargeCancellation(c: {
  chargeNetMinor: number;
  familyNetMinor: number;
  familyPaidMinor: number;
  refundPolicy: RefundPolicy;
  alreadyCancelled: boolean;
}): void {
  if (c.alreadyCancelled) throw new Error("هذه الرسوم ملغاة من قبل");
  if (
    !allowsExcess(c.refundPolicy) &&
    c.familyNetMinor - c.chargeNetMinor < c.familyPaidMinor
  )
    throw new Error(CANCEL_EXCEEDS_FAMILY_PAID);
}

/* ---------- allocation order ---------- */

/** The fixed order of fee kinds when everything else is equal. */
export const FEE_KIND_ORDER: readonly FeeItemKind[] = [
  "registration",
  "tuition",
  "books",
  "uniform",
  "activities",
  "transport",
  "other",
];

export type AllocationKey = {
  chargeId: Id;
  kind: Charge["kind"];
  chargedOn: IsoDate;
  /** null for an opening balance. */
  studentNumber: string | null;
  feeKind: FeeItemKind | null;
};

const kindRank = (k: FeeItemKind | null) =>
  k === null ? -1 : FEE_KIND_ORDER.indexOf(k);

/**
 * Opening balance first, then the oldest charge, then the student number,
 * the fee kind and finally the id: the same state always gives the same
 * order (and so the same allocations).
 */
export function compareForAllocation(a: AllocationKey, b: AllocationKey) {
  const ob = (k: AllocationKey) => (k.kind === "opening_balance" ? 0 : 1);
  return (
    ob(a) - ob(b) ||
    a.chargedOn.localeCompare(b.chargedOn) ||
    (a.studentNumber ?? "").localeCompare(b.studentNumber ?? "") ||
    kindRank(a.feeKind) - kindRank(b.feeKind) ||
    a.chargeId.localeCompare(b.chargeId)
  );
}

export type OpenCharge = AllocationKey & {
  currency: CurrencyCode;
  balanceMinor: number;
};

export type PaymentAllocationPlan = {
  allocations: { chargeId: Id; amountMinor: number }[];
  /** Left over after every open charge is covered (becomes family credit). */
  creditMinor: number;
};

/**
 * Spread a family payment over its open charges in allocation order. A
 * surplus is refused unless the policy turns it into family credit.
 */
export function allocatePayment(
  amountMinor: number,
  charges: readonly OpenCharge[],
  options: { allowCredit: boolean },
): PaymentAllocationPlan {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0)
    throw new RangeError("مبلغ الدفعة يجب أن يكون عدداً صحيحاً موجباً");
  const currencies = new Set(charges.map((c) => c.currency));
  if (currencies.size > 1)
    throw new FinanceInvariantError("بنود بعملات مختلفة في توزيع واحد");
  let left = amountMinor;
  const allocations: PaymentAllocationPlan["allocations"] = [];
  for (const c of [...charges]
    .filter((x) => x.balanceMinor > 0)
    .sort(compareForAllocation)) {
    if (left === 0) break;
    const take = Math.min(left, c.balanceMinor);
    allocations.push({ chargeId: c.chargeId, amountMinor: take });
    left -= take;
  }
  if (left > 0 && !options.allowCredit)
    throw new Error(PAYMENT_EXCEEDS_BALANCE);
  return { allocations, creditMinor: left };
}

/* ---------- internal re-allocation ---------- */

export type AllocationRow = {
  id: Id;
  paymentId: Id;
  chargeId: Id;
  amountMinor: number;
  reversesAllocationId: Id | null;
  createdAt: IsoDateTime;
};

export type RebalanceInput = {
  /** Every charge of the family in one currency, with its current net. */
  charges: readonly (AllocationKey & { netMinor: number })[];
  /** Effective allocation rows of the family's approved payments. */
  allocations: readonly AllocationRow[];
  /** Approved payments with their whole amount in this currency. */
  payments: readonly { id: Id; receivedOn: IsoDate; amountMinor: number }[];
  /** Also place money that was already unallocated (family credit). */
  consumeCredit: boolean;
};

export type RebalancePlan = {
  /** Positive amounts to reverse (new negative rows), newest allocation first. */
  reversals: {
    allocationId: Id;
    paymentId: Id;
    chargeId: Id;
    amountMinor: number;
  }[];
  allocations: { paymentId: Id; chargeId: Id; amountMinor: number }[];
  /** Freed money nothing could absorb (an excess over the family's net). */
  excessMinor: number;
};

/**
 * After a discount, a cancellation or a payer change a charge may hold more
 * than its net. The excess is reversed (newest allocations first) and placed
 * on the siblings' open charges in allocation order. Original rows are never
 * edited: the caller writes reversal rows and new rows from this plan.
 * The plan depends on the state only, never on call order or ids generated.
 */
export function planRebalance(input: RebalanceInput): RebalancePlan {
  const reversedOf = new Map<Id, number>();
  for (const a of input.allocations)
    if (a.reversesAllocationId)
      reversedOf.set(
        a.reversesAllocationId,
        (reversedOf.get(a.reversesAllocationId) ?? 0) - a.amountMinor,
      );
  const live = (a: AllocationRow) =>
    a.amountMinor - (reversedOf.get(a.id) ?? 0);

  const paidOn = new Map<Id, number>();
  for (const a of input.allocations)
    paidOn.set(a.chargeId, (paidOn.get(a.chargeId) ?? 0) + a.amountMinor);

  const freed = new Map<Id, number>();
  const reversals: RebalancePlan["reversals"] = [];
  const charges = [...input.charges].sort(compareForAllocation);
  for (const c of charges) {
    let excess = (paidOn.get(c.chargeId) ?? 0) - c.netMinor;
    if (excess <= 0) continue;
    const originals = input.allocations
      .filter(
        (a) => a.chargeId === c.chargeId && a.reversesAllocationId === null,
      )
      .filter((a) => live(a) > 0)
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
      );
    for (const a of originals) {
      if (excess === 0) break;
      const take = Math.min(excess, live(a));
      reversals.push({
        allocationId: a.id,
        paymentId: a.paymentId,
        chargeId: c.chargeId,
        amountMinor: take,
      });
      freed.set(a.paymentId, (freed.get(a.paymentId) ?? 0) + take);
      paidOn.set(c.chargeId, (paidOn.get(c.chargeId) ?? 0) - take);
      excess -= take;
    }
    invariant(excess === 0, `لا يمكن عكس الزائد على البند ${c.chargeId}`);
  }

  // Money to place, per payment: what was freed, plus old credit if asked.
  const pool = new Map<Id, number>(freed);
  if (input.consumeCredit) {
    const usedBy = new Map<Id, number>();
    for (const a of input.allocations)
      usedBy.set(a.paymentId, (usedBy.get(a.paymentId) ?? 0) + a.amountMinor);
    for (const p of input.payments) {
      const unallocated = p.amountMinor - (usedBy.get(p.id) ?? 0);
      if (unallocated > 0) pool.set(p.id, (pool.get(p.id) ?? 0) + unallocated);
    }
  }

  const payments = [...input.payments].sort(
    (a, b) =>
      a.receivedOn.localeCompare(b.receivedOn) || a.id.localeCompare(b.id),
  );
  const allocations: RebalancePlan["allocations"] = [];
  for (const c of charges) {
    let open = c.netMinor - (paidOn.get(c.chargeId) ?? 0);
    for (const p of payments) {
      if (open <= 0) break;
      const has = pool.get(p.id) ?? 0;
      if (has <= 0) continue;
      const take = Math.min(open, has);
      allocations.push({
        paymentId: p.id,
        chargeId: c.chargeId,
        amountMinor: take,
      });
      pool.set(p.id, has - take);
      open -= take;
    }
    paidOn.set(c.chargeId, c.netMinor - open);
  }

  // Excess = freed money left over (old credit left over stays credit).
  const freedTotal = [...freed.values()].reduce((s, n) => s + n, 0);
  const placed = allocations.reduce((s, a) => s + a.amountMinor, 0);
  const excessMinor = Math.max(0, freedTotal - placed);
  return { reversals, allocations, excessMinor };
}

/** What cancelling or refunding writes: positive amounts, each a new negative row. */
export type AllocationReversal = {
  allocationId: Id;
  chargeId: Id;
  amountMinor: number;
};

/** The receipt's own rows with what is left of each after its reversals. */
function stillAllocated(rows: readonly AllocationRow[]) {
  return rows
    .filter((a) => a.reversesAllocationId === null)
    .map((a) => ({
      row: a,
      leftMinor:
        a.amountMinor +
        total(rows.filter((r) => r.reversesAllocationId === a.id)),
    }))
    .filter((x) => x.leftMinor > 0);
}

/**
 * Cancelling a receipt takes back what each of its allocations still holds:
 * one already moved by a re-allocation only for what is left of it.
 */
export function planCancellation(
  allocations: readonly AllocationRow[],
): AllocationReversal[] {
  return stillAllocated(allocations).map(({ row, leftMinor }) => ({
    allocationId: row.id,
    chargeId: row.chargeId,
    amountMinor: leftMinor,
  }));
}

/**
 * Giving money back takes first what the receipt holds unused, then what it
 * paid on charges from the last one covered backwards, so the oldest fees
 * stay paid. Rows of one moment follow the allocation order of their charges.
 */
export function planRefund(input: {
  amountMinor: number;
  /** What the school still holds of the receipt. */
  heldMinor: number;
  allocations: readonly AllocationRow[];
  /** The charges the receipt paid on. */
  charges: readonly AllocationKey[];
}): AllocationReversal[] {
  const { amountMinor, heldMinor } = input;
  invariant(
    amountMinor > 0 && amountMinor <= heldMinor,
    "المبلغ المسترد أكبر مما بقي من الإيصال",
  );
  const keys = new Map(input.charges.map((c) => [c.chargeId, c]));
  const keyOf = (a: AllocationRow) => {
    const k = keys.get(a.chargeId);
    invariant(k !== undefined, `رسوم غير معروفة في الإيصال ${a.chargeId}`);
    return k;
  };
  const live = stillAllocated(input.allocations).sort(
    (a, b) =>
      b.row.createdAt.localeCompare(a.row.createdAt) ||
      compareForAllocation(keyOf(b.row), keyOf(a.row)),
  );
  const unused = heldMinor - live.reduce((s, x) => s + x.leftMinor, 0);
  let left = Math.max(0, amountMinor - unused);
  const out: AllocationReversal[] = [];
  for (const { row, leftMinor } of live) {
    if (left === 0) break;
    const take = Math.min(left, leftMinor);
    out.push({ allocationId: row.id, chargeId: row.chargeId, amountMinor: take });
    left -= take;
  }
  invariant(left === 0, "لا يغطي الإيصال المبلغ المسترد");
  return out;
}

/** Cash when the receipt had cash, else the way its first line was paid. */
export const refundMethodOf = (methods: readonly PaymentMethod[]): PaymentMethod =>
  methods.includes("cash") ? "cash" : (methods[0] ?? "cash");

/**
 * What `settleFamily` writes: the re-allocation plan, refused when money
 * freed by a discount or a cancellation finds no place and the policy
 * forbids an excess (the required would fall below what was paid).
 */
export const SETTLEMENT_EXCESS_MESSAGE =
  "يصير المطلوب من ولي الأمر أقل مما دفعه؛ ألغِ إيصالاً أولاً";

export function planFamilySettlement(
  input: Omit<RebalanceInput, "consumeCredit"> & { refundPolicy: RefundPolicy },
): RebalancePlan {
  const { refundPolicy, ...rest } = input;
  const plan = planRebalance({
    ...rest,
    consumeCredit: refundPolicy === "family_credit",
  });
  if (plan.excessMinor > 0 && !allowsExcess(refundPolicy))
    throw validation(SETTLEMENT_EXCESS_MESSAGE);
  return plan;
}

/** Money of approved payments not allocated to any charge, per currency. */
export function unallocatedCredit(
  payments: readonly { id: Id; currency: CurrencyCode; heldMinor: number }[],
  allocations: readonly { paymentId: Id; amountMinor: number }[],
): Map<CurrencyCode, number> {
  const out = new Map<CurrencyCode, number>();
  for (const p of payments) {
    const used = allocations
      .filter((a) => a.paymentId === p.id)
      .reduce((s, a) => s + a.amountMinor, 0);
    const left = p.heldMinor - used;
    if (left > 0) out.set(p.currency, (out.get(p.currency) ?? 0) + left);
  }
  return out;
}

/* ---------- cumulative schedule (DEC-026) ---------- */

export type ScheduleLineState = "paid" | "partial" | "upcoming" | "overdue";

export type ScheduleLineStatus = ScheduleLine & {
  /** The line as counted: lines beyond the net are trimmed. */
  effectiveMinor: number;
  coveredMinor: number;
  remainingMinor: number;
  state: ScheduleLineState;
};

export type ScheduleStatus = {
  lines: ScheduleLineStatus[];
  scheduledMinor: number;
  expectedToDateMinor: number;
  overdueMinor: number;
};

export const sortLines = <T extends { dueDate: IsoDate }>(
  lines: readonly T[],
) =>
  lines
    .map((l, i) => ({ l, i }))
    .sort((a, b) => a.l.dueDate.localeCompare(b.l.dueDate) || a.i - b.i)
    .map((x) => x.l);

/**
 * Each line's state, cumulatively: what was paid up to `asOf` covers the
 * earliest lines first. A line due on or before `asOf` and not covered is
 * overdue; overdue = max(0, expected up to asOf - paid up to asOf).
 */
export function scheduleStatus(
  lines: readonly ScheduleLine[],
  netMinor: number,
  paidMinor: number,
  asOf: IsoDate,
): ScheduleStatus {
  let room = Math.max(0, netMinor);
  let cover = Math.max(0, paidMinor);
  let expected = 0;
  let scheduled = 0;
  const out = sortLines(lines).map((line): ScheduleLineStatus => {
    const effectiveMinor = Math.min(line.amountMinor, room);
    room -= effectiveMinor;
    scheduled += effectiveMinor;
    const coveredMinor = Math.min(cover, effectiveMinor);
    cover -= coveredMinor;
    const remainingMinor = effectiveMinor - coveredMinor;
    const due = line.dueDate <= asOf;
    if (due) expected += effectiveMinor;
    const state: ScheduleLineState =
      remainingMinor === 0
        ? "paid"
        : due
          ? "overdue"
          : coveredMinor > 0
            ? "partial"
            : "upcoming";
    return { ...line, effectiveMinor, coveredMinor, remainingMinor, state };
  });
  return {
    lines: out,
    scheduledMinor: scheduled,
    expectedToDateMinor: expected,
    overdueMinor: Math.max(0, expected - Math.max(0, paidMinor)),
  };
}

/** Add months keeping the day, clamped to the month's last day. */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = idx % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${String(ny).padStart(4, "0")}-${String(nm + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export const scheduleLineLabel = (n: number) => `الدفعة ${n}`;

/** Split an amount into `count` equal parts; the remainder goes to the last. */
export function splitEqually(totalMinor: number, count: number): number[] {
  if (count <= 0 || totalMinor <= 0) return [];
  const part = Math.floor(totalMinor / count);
  return Array.from({ length: count }, (_, i) =>
    i === count - 1 ? totalMinor - part * (count - 1) : part,
  ).filter((n) => n > 0);
}

/** Equal lines from `startDate`; the rounding remainder goes to the last line. */
export function suggestSchedule(
  netTotalMinor: number,
  mode: ScheduleMode,
  count: number,
  intervalMonths: number,
  startDate: IsoDate,
): ScheduleLine[] {
  if (mode === "none" || netTotalMinor <= 0) return [];
  if (mode === "single")
    return [
      {
        dueDate: startDate,
        amountMinor: netTotalMinor,
        label: scheduleLineLabel(1),
      },
    ];
  return splitEqually(netTotalMinor, Math.max(1, count)).map(
    (amountMinor, i) => ({
      dueDate: addMonths(startDate, i * intervalMonths),
      amountMinor,
      label: scheduleLineLabel(i + 1),
    }),
  );
}

/**
 * Keep what is already covered by payments (a partly paid line shrinks to
 * its paid part) and spread the rest of the net over `dates`, equally. A
 * part due on the same day as the partly paid line is added to that line.
 */
export function rescheduleRemaining(
  lines: readonly ScheduleLine[],
  netMinor: number,
  paidMinor: number,
  dates: readonly IsoDate[],
): ScheduleLine[] {
  let cover = Math.max(0, Math.min(paidMinor, netMinor));
  const kept: ScheduleLine[] = [];
  for (const line of sortLines(lines)) {
    if (cover <= 0) break;
    const take = Math.min(cover, line.amountMinor);
    kept.push({ ...line, amountMinor: take });
    cover -= take;
  }
  if (cover > 0 && kept.length > 0) {
    const lastKept = kept[kept.length - 1];
    if (lastKept) lastKept.amountMinor += cover;
  }
  const keptTotal = kept.reduce((s, l) => s + l.amountMinor, 0);
  const rest = netMinor - keptTotal;
  const parts = splitEqually(rest, dates.length);
  const out = [...kept];
  parts.forEach((amountMinor, i) => {
    const dueDate = dates[i] ?? dates[dates.length - 1] ?? "";
    const last = out[out.length - 1];
    // A partly paid line due that day takes the new part: one payment a day.
    if (last && last.dueDate === dueDate) last.amountMinor += amountMinor;
    else
      out.push({
        dueDate,
        amountMinor,
        label: scheduleLineLabel(out.length + 1),
      });
  });
  return out;
}

/**
 * A new child's fees join the payer's dates (DEC-028): the extra amount is
 * split over the lines still to come, and lines already due keep their
 * amounts, so what is overdue stays overdue (only «تغيير التقسيط» moves
 * it). With no line to come, one line a month after `asOf` takes it all.
 */
export function addToComingLines(
  lines: readonly ScheduleLine[],
  extraMinor: number,
  asOf: IsoDate,
): ScheduleLine[] {
  const sorted = sortLines(lines).map((l) => ({ ...l }));
  if (extraMinor <= 0) return sorted;
  const coming = sorted.filter((l) => l.dueDate > asOf);
  if (coming.length === 0)
    return [
      ...sorted,
      {
        dueDate: addMonths(asOf, 1),
        amountMinor: extraMinor,
        label: scheduleLineLabel(sorted.length + 1),
      },
    ];
  const part = Math.floor(extraMinor / coming.length);
  coming.forEach((l, i) => {
    l.amountMinor +=
      i === coming.length - 1 ? extraMinor - part * (coming.length - 1) : part;
  });
  return sorted;
}

/** Dates for "spread the rest over N payments", one per interval from `start`. */
export const datesFrom = (
  start: IsoDate,
  count: number,
  intervalMonths: number,
) =>
  Array.from({ length: Math.max(1, count) }, (_, i) =>
    addMonths(start, i * intervalMonths),
  );

/**
 * Dates of the coming lines not yet covered (for "redistribute the rest over
 * the schedule"); a month after `asOf` when none is left.
 */
export function comingDates(
  lines: readonly ScheduleLine[],
  netMinor: number,
  paidMinor: number,
  asOf: IsoDate,
): IsoDate[] {
  const status = scheduleStatus(
    lines,
    Math.max(netMinor, total(lines)),
    paidMinor,
    asOf,
  );
  const dates = status.lines
    .filter((l) => l.dueDate > asOf && l.state !== "paid")
    .map((l) => l.dueDate);
  return dates.length > 0 ? dates : [addMonths(asOf, 1)];
}

/* ---------- summaries ---------- */

export type ChargeTotals = {
  currency: CurrencyCode;
  grossMinor: number;
  discountMinor: number;
  surchargeMinor: number;
  netMinor: number;
  paidMinor: number;
  remainingMinor: number;
};

const emptyTotals = (currency: CurrencyCode): ChargeTotals => ({
  currency,
  grossMinor: 0,
  discountMinor: 0,
  surchargeMinor: 0,
  netMinor: 0,
  paidMinor: 0,
  remainingMinor: 0,
});

/** Per currency (never summed across currencies), cancelled charges left out. */
export function chargeTotals(
  charges: readonly ChargeLike[],
  adjustments: readonly AdjustmentLike[],
  allocations: readonly AllocationLike[],
): ChargeTotals[] {
  const by = new Map<CurrencyCode, ChargeTotals>();
  for (const c of charges) {
    if (c.lifecycle === "cancelled") continue;
    const t = by.get(c.currency) ?? emptyTotals(c.currency);
    const adj = forCharge(adjustments, c.id);
    t.grossMinor += c.amountMinor;
    // A cancelled discount gives back a discount; it is no surcharge.
    const discounts = adj.filter((a) => a.amountMinor < 0 || Boolean(a.reversesAdjustmentId));
    t.discountMinor += -total(discounts);
    t.surchargeMinor += total(adj) - total(discounts);
    t.netMinor += netOfCharge(c, adjustments);
    t.paidMinor += paidOnCharge(c, allocations);
    t.remainingMinor += balanceOfCharge(c, adjustments, allocations);
    by.set(c.currency, t);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export type FamilySummaryInput = {
  charges: readonly ChargeLike[];
  adjustments: readonly AdjustmentLike[];
  allocations: readonly AllocationLike[];
  schedules: readonly {
    academicYearId: Id;
    currency: CurrencyCode;
    lines: readonly ScheduleLine[];
  }[];
  /** Unallocated money of approved payments, per currency. */
  credit?: ReadonlyMap<CurrencyCode, number>;
};

/**
 * The family's figures per currency: total, discounts, net, paid, remaining,
 * cumulative overdue and the part no schedule covers. Overdue comes from
 * each year's schedule (paid up to `asOf` against expected up to `asOf`);
 * a year without a schedule has no overdue, only a remaining balance.
 */
export function familyAccountSummary(
  input: FamilySummaryInput,
  asOf: IsoDate,
  academicYearId?: Id,
): AccountSummary[] {
  const charges = input.charges.filter(
    (c) => academicYearId === undefined || c.academicYearId === academicYearId,
  );
  const groups = new Map<string, ChargeLike[]>();
  for (const c of charges) {
    const key = `${c.academicYearId ?? ""}|${c.currency}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const by = new Map<CurrencyCode, AccountSummary>();
  const empty = (currency: CurrencyCode): AccountSummary => ({
    ...emptyTotals(currency),
    overdueMinor: 0,
    scheduledMinor: 0,
    unscheduledMinor: 0,
    creditMinor: input.credit?.get(currency) ?? 0,
    hasSchedule: false,
  });
  for (const [key, group] of [...groups.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const [yearId = "", currency = ""] = key.split("|");
    const [t] = chargeTotals(group, input.adjustments, input.allocations);
    const s = by.get(currency) ?? empty(currency);
    if (t) {
      s.grossMinor += t.grossMinor;
      s.discountMinor += t.discountMinor;
      s.surchargeMinor += t.surchargeMinor;
      s.netMinor += t.netMinor;
      s.paidMinor += t.paidMinor;
      s.remainingMinor += t.remainingMinor;
    }
    const schedule = input.schedules.find(
      (x) => x.academicYearId === yearId && x.currency === currency,
    );
    if (schedule && schedule.lines.length > 0 && t) {
      const ids = new Set(
        group.filter((c) => c.lifecycle === "active").map((c) => c.id),
      );
      const paidUpTo = total(
        input.allocations.filter(
          (a) =>
            ids.has(a.chargeId) &&
            (a.receivedOn === undefined || a.receivedOn <= asOf),
        ),
      );
      const st = scheduleStatus(schedule.lines, t.netMinor, paidUpTo, asOf);
      s.hasSchedule = true;
      s.overdueMinor += st.overdueMinor;
      s.scheduledMinor += st.scheduledMinor;
      s.unscheduledMinor += Math.max(0, t.netMinor - st.scheduledMinor);
    }
    by.set(currency, s);
  }
  for (const [currency, credit] of input.credit ?? [])
    if (credit > 0 && !by.has(currency)) by.set(currency, empty(currency));
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/** متأخر / عليه متبقٍ / مسدد / بلا رسوم, across currencies. */
export function familyStanding(
  summaries: readonly Pick<
    AccountSummary,
    "netMinor" | "remainingMinor" | "overdueMinor"
  >[],
): AccountStanding {
  if (summaries.some((s) => s.overdueMinor > 0)) return "overdue";
  if (summaries.some((s) => s.remainingMinor > 0)) return "remaining";
  if (summaries.some((s) => s.netMinor > 0)) return "paid";
  return "none";
}

/* ---------- discount suggestions ---------- */

/** What ranks a child among the family's enrolled children. */
export type SiblingRank = {
  studentId: Id;
  studentNumber: string;
  birthDate: IsoDate;
  /** Start of the child's first enrollment in the school (any year). */
  firstEnrolledOn: IsoDate;
};

/**
 * 1 = the first child under the policy's order (DEC-027): enrollment = the
 * earliest first enrollment (ties by student number); age = the eldest.
 */
export function siblingOrder(
  children: readonly SiblingRank[],
  studentId: Id,
  by: SiblingOrderBy,
): number {
  const sorted = [...children].sort(
    (a, b) =>
      (by === "enrollment"
        ? a.firstEnrolledOn.localeCompare(b.firstEnrolledOn) ||
          a.studentNumber.localeCompare(b.studentNumber, "en", {
            numeric: true,
          })
        : a.birthDate.localeCompare(b.birthDate)) ||
      a.studentId.localeCompare(b.studentId),
  );
  return sorted.findIndex((c) => c.studentId === studentId) + 1;
}

type SuggestablePreset = Pick<
  DiscountPreset,
  "id" | "type" | "currency" | "siblingOrderAtLeast" | "archivedAt"
>;

/**
 * Presets whose sibling rule the student meets; only the most specific rule
 * (the highest N reached). Suggestions only: nothing is applied by itself.
 */
export function suggestDiscounts(
  family: { children: readonly SiblingRank[] },
  student: { studentId: Id; currency: CurrencyCode },
  presets: readonly SuggestablePreset[],
  by: SiblingOrderBy,
): Id[] {
  const order = siblingOrder(family.children, student.studentId, by);
  if (order < 2) return [];
  const eligible = presets.filter(
    (p) =>
      p.archivedAt === null &&
      p.siblingOrderAtLeast !== null &&
      order >= p.siblingOrderAtLeast &&
      (p.type === "percent" || p.currency === student.currency),
  );
  const best = Math.max(0, ...eligible.map((p) => p.siblingOrderAtLeast ?? 0));
  return eligible
    .filter((p) => p.siblingOrderAtLeast === best)
    .map((p) => p.id)
    .sort();
}

/**
 * Family alerts (DEC-027): children with fees this year who now qualify for a
 * sibling preset they do not have — e.g. a younger child once an elder one is
 * enrolled under the age order. None for a child who already has any sibling
 * preset (no stacking; moving to a higher one is a manual choice), and none
 * the user dismissed.
 */
export function siblingDiscountAlerts(
  children: readonly (SiblingRank & {
    /** Currency of the child's fees this year; null = no fees yet. */
    currency: CurrencyCode | null;
    appliedPresetIds: readonly Id[];
  })[],
  presets: readonly SuggestablePreset[],
  by: SiblingOrderBy,
  dismissed: readonly { studentId: Id; presetId: Id }[],
): { studentId: Id; presetId: Id; order: number }[] {
  const siblingPresets = new Set(
    presets.filter((p) => p.siblingOrderAtLeast !== null).map((p) => p.id),
  );
  const alerts: { studentId: Id; presetId: Id; order: number }[] = [];
  for (const child of children) {
    if (child.currency === null) continue;
    if (child.appliedPresetIds.some((id) => siblingPresets.has(id))) continue;
    const order = siblingOrder(children, child.studentId, by);
    for (const presetId of suggestDiscounts(
      { children },
      { studentId: child.studentId, currency: child.currency },
      presets,
      by,
    ))
      if (
        !dismissed.some(
          (d) => d.studentId === child.studentId && d.presetId === presetId,
        )
      )
        alerts.push({ studentId: child.studentId, presetId, order });
  }
  return alerts.sort((a, b) => a.order - b.order);
}

/** The adjustment amount (negative) a preset gives on a gross amount. */
export function presetAmount(
  preset: Pick<DiscountPreset, "type" | "value">,
  grossMinor: number,
): number {
  const raw =
    preset.type === "percent"
      ? percentOf(grossMinor, preset.value)
      : Math.round(preset.value);
  return -Math.min(raw, grossMinor);
}

/** The item a sibling preset applies to: tuition, else the largest one. */
export function discountTarget<T extends { kind: string; amountMinor: number }>(
  items: readonly T[],
): T | undefined {
  return (
    items.find((i) => i.kind === "tuition") ??
    [...items].sort((a, b) => b.amountMinor - a.amountMinor)[0]
  );
}
