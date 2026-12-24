/**
 * The canteen's rules (DEC-049), pure and shared by the mock and the server:
 * the week, the periods of the report, the figures, and who may change a row.
 */
import { addDays, formatDateAr } from "./dates";
import { can } from "./permissions";
import { reportPeriod } from "./reports";
import type {
  CanteenReport,
  CanteenReportStep,
  CanteenStatus,
  CanteenTotals,
  CurrencyCode,
  Grant,
  Id,
  IsoDate,
} from "./schemas";

/** 0 Sunday … 5 Friday, 6 Saturday. */
const weekday = (date: IsoDate) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Every day but Friday: nothing is recorded on it, so nothing falls between two weeks. */
export const isCanteenDay = (date: IsoDate): boolean => weekday(date) !== 5;

/** The week of a date, Saturday to Thursday (the owner's); a Friday shows the week just ended. */
export function canteenWeekOf(date: IsoDate): { from: IsoDate; to: IsoDate } {
  const from = addDays(date, -((weekday(date) + 1) % 7));
  return { from, to: addDays(from, 5) };
}

/** The six days of the week that starts on `from`. */
export const weekDays = (from: IsoDate): IsoDate[] =>
  Array.from({ length: 6 }, (_, i) => addDays(from, i));

/* ---------- the periods of the report ---------- */

export const CANTEEN_PERIODS = [
  "day",
  "week",
  "month",
  "quarter",
  "year",
] as const;
export type CanteenPeriod = (typeof CANTEEN_PERIODS)[number];

export const canteenPeriodLabels: Record<CanteenPeriod, string> = {
  day: "اليوم",
  week: "الأسبوع",
  month: "الشهر",
  quarter: "ربع السنة",
  year: "السنة",
};

/** The period that holds `date`; months, quarters and years are the calendar's. */
export function canteenPeriodOf(
  kind: CanteenPeriod,
  date: IsoDate,
): { from: IsoDate; to: IsoDate } {
  if (kind === "day") return { from: date, to: date };
  if (kind === "week") return canteenWeekOf(date);
  const { from, to } = reportPeriod(kind, date);
  return { from, to };
}

/** A day of the period before, or after, the one that holds `date`. */
export function besidePeriod(
  kind: CanteenPeriod,
  date: IsoDate,
  side: "before" | "after",
): IsoDate {
  const { from, to } = canteenPeriodOf(kind, date);
  const step = side === "before" ? -1 : 1;
  const day = addDays(side === "before" ? from : to, step);
  // Days and weeks pass over the Friday between them.
  return (kind === "day" || kind === "week") && !isCanteenDay(day)
    ? addDays(day, step)
    : day;
}

const QUARTERS = ["الأول", "الثاني", "الثالث", "الرابع"];

const monthTitle = (date: IsoDate) =>
  new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

/** The period in words: «ديسمبر 2026»، «الربع الرابع 2026»… */
export function canteenPeriodTitle(kind: CanteenPeriod, date: IsoDate): string {
  const { from, to } = canteenPeriodOf(kind, date);
  const year = from.slice(0, 4);
  switch (kind) {
    case "day":
      return formatDateAr(from);
    case "week":
      return `${formatDateAr(from)} – ${formatDateAr(to)}`;
    case "month":
      return monthTitle(from);
    case "quarter":
      return `الربع ${QUARTERS[Math.floor((Number(from.slice(5, 7)) - 1) / 3)]} ${year}`;
    case "year":
      return `سنة ${year}`;
  }
}

/** A quarter and a year are read month by month, the rest day by day. */
export const canteenStepOf = (kind: CanteenPeriod): CanteenReportStep =>
  kind === "quarter" || kind === "year" ? "month" : "day";

/** A row of the report in words. */
export const canteenRowTitle = (step: CanteenReportStep, start: IsoDate) =>
  step === "month" ? monthTitle(start) : formatDateAr(start);

/* ---------- figures ---------- */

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

/** The totals of a period, and the same figures day by day or month by month. */
export function canteenReportTotals(input: {
  step: CanteenReportStep;
  currencies: readonly CurrencyCode[];
  revenues: readonly (RevenueFact & { date: IsoDate })[];
  purchases: readonly (PurchaseFact & { date: IsoDate })[];
}): CanteenReport["totals"] {
  const { step, currencies, revenues, purchases } = input;
  const startOf = (date: IsoDate): IsoDate =>
    step === "month" ? `${date.slice(0, 7)}-01` : date;
  const starts = [
    ...new Set([...revenues, ...purchases].map((r) => startOf(r.date))),
  ].sort();
  const rows = starts.flatMap((start) => {
    const here = (r: { date: IsoDate }) => startOf(r.date) === start;
    return canteenTotals({
      currencies: [],
      revenues: revenues.filter(here),
      purchases: purchases.filter(here),
    }).map((t) => ({ ...t, start }));
  });
  return canteenTotals({ currencies, revenues, purchases }).map((t) => ({
    ...t,
    rows: rows.filter((r) => r.currency === t.currency),
  }));
}

/** Why nothing may be recorded on this day, or null. */
export const canteenDateProblem = (
  date: IsoDate,
  today: IsoDate,
): string | null =>
  date > today ? CANTEEN_FUTURE : isCanteenDay(date) ? null : CANTEEN_FRIDAY;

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
export const CANTEEN_FRIDAY =
  "الجمعة ليست من أسبوع المقصف؛ اختر يوماً من السبت إلى الخميس";
export const CANTEEN_DAY_TAKEN =
  "إيراد هذا اليوم مسجَّل من قبل؛ عدّله بدل إدخاله مرة أخرى";
export const CANTEEN_CANCELLED = "هذا السجل ملغى؛ لا يُعدَّل ولا يُلغى مرة أخرى";
