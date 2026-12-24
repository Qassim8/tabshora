/**
 * The canteen's rules (DEC-049), pure and shared by the mock and the server:
 * the week, the figures, and who may change a row.
 */
import { addDays } from "./dates";
import { can } from "./permissions";
import type {
  CanteenStatus,
  CanteenTotals,
  CurrencyCode,
  Grant,
  Id,
  IsoDate,
} from "./schemas";

/** The week of a date, Sunday to Saturday: the school week starts on Sunday. */
export function canteenWeekOf(date: IsoDate): { from: IsoDate; to: IsoDate } {
  const from = addDays(date, -new Date(`${date}T00:00:00Z`).getUTCDay());
  return { from, to: addDays(from, 6) };
}

/** The seven days of the week that starts on `from`. */
export const weekDays = (from: IsoDate): IsoDate[] =>
  Array.from({ length: 7 }, (_, i) => addDays(from, i));

type RevenueFact = {
  currency: CurrencyCode;
  paperMinor: number;
  coinsMinor: number;
  status: CanteenStatus;
};
type PurchaseFact = {
  currency: CurrencyCode;
  amountMinor: number;
  status: CanteenStatus;
  /** Invoices added up in this row (1 when it is one invoice). */
  count?: number;
};

/**
 * Revenue, purchases and net, per currency and never across currencies. A
 * currency of `currencies` shows even with nothing recorded; the cancelled
 * rows count for nothing.
 */
export function canteenTotals(input: {
  currencies: readonly CurrencyCode[];
  revenues: readonly RevenueFact[];
  purchases: readonly PurchaseFact[];
}): CanteenTotals[] {
  const by = new Map<CurrencyCode, CanteenTotals>();
  const at = (currency: CurrencyCode): CanteenTotals => {
    let t = by.get(currency);
    if (!t) {
      t = {
        currency,
        paperMinor: 0,
        coinsMinor: 0,
        revenueMinor: 0,
        purchasesMinor: 0,
        netMinor: 0,
        purchaseCount: 0,
      };
      by.set(currency, t);
    }
    return t;
  };
  input.currencies.forEach(at);
  for (const r of input.revenues) {
    if (r.status !== "recorded") continue;
    const t = at(r.currency);
    t.paperMinor += r.paperMinor;
    t.coinsMinor += r.coinsMinor;
  }
  for (const p of input.purchases) {
    if (p.status !== "recorded") continue;
    const t = at(p.currency);
    t.purchasesMinor += p.amountMinor;
    t.purchaseCount += p.count ?? 1;
  }
  return [...by.values()]
    .map((t) => {
      const revenueMinor = t.paperMinor + t.coinsMinor;
      return { ...t, revenueMinor, netMinor: revenueMinor - t.purchasesMinor };
    })
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/** `update` edits any recorded row, `cancel` cancels one; a cancelled row is final. */
export function canteenRights(
  row: { branchId: Id; status: CanteenStatus },
  grants: readonly Grant[],
): { canEdit: boolean; canCancel: boolean } {
  const live = row.status === "recorded";
  const at = { branchId: row.branchId };
  return {
    canEdit: live && can(grants, "update", "canteen", at),
    canCancel: live && can(grants, "cancel", "canteen", at),
  };
}

export const CANTEEN_FUTURE = "لا يُسجَّل للمقصف شيء بتاريخ بعد اليوم";
export const CANTEEN_DAY_TAKEN =
  "إيراد هذا اليوم مسجَّل من قبل؛ عدّله بدل إدخاله مرة أخرى";
export const CANTEEN_CANCELLED = "هذا السجل ملغى؛ لا يُعدَّل ولا يُلغى مرة أخرى";
