/**
 * The pure part of transfer and withdrawal (§4.3, §5.3), shared by the mock
 * and the server: the reason written on a closed enrollment, and what closing
 * it does to the money (the settlement preview).
 */
import { balanceOfCharge, netOfCharge, paidOnCharge } from "./finance";
import type { AdjustmentLike, AllocationLike, ChargeLike } from "./finance";
import { withdrawalReasonLabels } from "./labels";
import type {
  CurrencyCode,
  Id,
  IsoDate,
  RefundPolicy,
  SettlementCharge,
  SettlementPreview,
  WithdrawalReason,
} from "./schemas";

export const withdrawalReasonText = (code: WithdrawalReason, text: string) =>
  code === "other"
    ? text
    : text
      ? `${withdrawalReasonLabels[code]}: ${text}`
      : withdrawalReasonLabels[code];

export const WITHDRAWAL_WAIVER_REASON = "إعفاء عند الانسحاب";

export type SettlementInput = {
  enrollmentId: Id;
  endDate: IsoDate;
  /** The child's active charges of the year. */
  charges: readonly (ChargeLike & { description: string })[];
  adjustments: readonly AdjustmentLike[];
  allocations: readonly AllocationLike[];
  /** The payer's family account, if the child has one. */
  familyAccountId: Id | null;
  withdrawalPolicy: SettlementPreview["withdrawalPolicy"];
  refundPolicy: RefundPolicy;
  canWaive: boolean;
  /** Unallocated money of the family's approved payments, per currency. */
  credit: ReadonlyMap<CurrencyCode, number>;
  sourceCurrency: CurrencyCode;
  /** Currency of the destination branch (transfer only). */
  targetCurrency: CurrencyCode | null;
};

export function buildSettlement(i: SettlementInput): SettlementPreview {
  const rows: SettlementCharge[] = i.charges.map((charge) => ({
    chargeId: charge.id,
    description: charge.description,
    currency: charge.currency,
    netMinor: netOfCharge(charge, i.adjustments),
    paidMinor: paidOnCharge(charge, i.allocations),
    remainingMinor: balanceOfCharge(charge, i.adjustments, i.allocations),
  }));
  const shares = new Map<CurrencyCode, SettlementPreview["shares"][number]>();
  for (const r of rows) {
    const s = shares.get(r.currency) ?? {
      currency: r.currency,
      netMinor: 0,
      paidMinor: 0,
      remainingMinor: 0,
    };
    s.netMinor += r.netMinor;
    s.paidMinor += r.paidMinor;
    s.remainingMinor += r.remainingMinor;
    shares.set(r.currency, s);
  }
  const shareList = [...shares.values()].sort((a, b) =>
    a.currency.localeCompare(b.currency),
  );
  return {
    enrollmentId: i.enrollmentId,
    familyAccountId: i.familyAccountId,
    endDate: i.endDate,
    charges: rows,
    shares: shareList,
    withdrawalPolicy: i.withdrawalPolicy,
    refundPolicy: i.refundPolicy,
    waiver:
      i.withdrawalPolicy === "waive_unpaid"
        ? shareList
            .filter((s) => s.remainingMinor > 0)
            .map((s) => ({ currency: s.currency, amountMinor: s.remainingMinor }))
        : [],
    canWaive: i.canWaive,
    familyExcess: [...i.credit].map(([currency, amountMinor]) => ({
      currency,
      amountMinor,
    })),
    targetCurrency:
      i.targetCurrency !== null && i.targetCurrency !== i.sourceCurrency
        ? i.targetCurrency
        : null,
    sourceCurrency: i.sourceCurrency,
  };
}
