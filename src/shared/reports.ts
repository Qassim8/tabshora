/**
 * Pure report rules (DEC-031): periods, what was due and collected in them,
 * expenses by category and the cash-basis net. No I/O, and never a sum across
 * currencies: every total is per currency.
 *
 * Basis of the figures:
 * - due in the period = lines of the families' payment schedules (DEC-026)
 *   dated inside it, trimmed to the net fees;
 * - collected in the period = receipts − receipts cancelled − refunds, by the
 *   date written in the cash ledger (a cancellation counts on the day it was
 *   made, like the cash itself — a closed day never changes, DEC-030);
 * - arrears = max(0, expected up to the end − paid up to it), cumulative.
 */
import { addDays } from "./dates";
import { scheduleStatus } from "./finance";
import type {
  CashMovement,
  CurrencyCode,
  Id,
  IsoDate,
  ScheduleLine,
} from "./schemas";

/* ---------- periods ---------- */

export type PeriodKind = "month" | "quarter" | "year" | "custom";

export const periodKindLabels: Record<PeriodKind, string> = {
  month: "هذا الشهر",
  quarter: "هذا الربع",
  year: "هذا العام",
  custom: "مخصصة",
};

export type ReportPeriod = { kind: PeriodKind; from: IsoDate; to: IsoDate };

/** The longest custom period (days): two years. */
export const MAX_PERIOD_DAYS = 731;

const pad = (n: number) => String(n).padStart(2, "0");
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Days from `from` to `to`, both included. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  const ms =
    Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/**
 * The period for a choice, around `today` (the school's day, never the
 * browser's). A quarter is a calendar quarter; «هذا العام» is the selected
 * academic year (the calendar year when none).
 */
export function reportPeriod(
  kind: PeriodKind,
  today: IsoDate,
  opts: {
    academicYear?: { startDate: IsoDate; endDate: IsoDate } | null;
    custom?: { from: IsoDate; to: IsoDate } | null;
  } = {},
): ReportPeriod {
  const [y = 0, m = 1] = today.split("-").map(Number);
  switch (kind) {
    case "month":
      return {
        kind,
        from: `${y}-${pad(m)}-01`,
        to: `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`,
      };
    case "quarter": {
      const first = Math.floor((m - 1) / 3) * 3 + 1;
      const last = first + 2;
      return {
        kind,
        from: `${y}-${pad(first)}-01`,
        to: `${y}-${pad(last)}-${pad(daysInMonth(y, last))}`,
      };
    }
    case "year": {
      const ay = opts.academicYear;
      return ay
        ? { kind, from: ay.startDate, to: ay.endDate }
        : { kind, from: `${y}-01-01`, to: `${y}-12-31` };
    }
    case "custom": {
      const c = opts.custom;
      return c
        ? { kind, from: c.from, to: c.to }
        : { ...reportPeriod("month", today), kind };
    }
  }
}

/** Why a period cannot be reported, or null. */
export function periodProblem(p: ReportPeriod): string | null {
  if (!p.from || !p.to) return "اختر تاريخ البداية والنهاية";
  if (p.from > p.to) return "تاريخ البداية بعد تاريخ النهاية";
  if (daysBetween(p.from, p.to) > MAX_PERIOD_DAYS)
    return "الفترة أطول من سنتين؛ اختر فترة أقصر";
  return null;
}

/** Where cumulative figures are read: the period's end, or today while it runs. */
export const asOfOf = (p: ReportPeriod, today: IsoDate): IsoDate =>
  p.to < today ? p.to : today;

export const inPeriod = (date: IsoDate, p: Pick<ReportPeriod, "from" | "to">) =>
  date >= p.from && date <= p.to;

/** The previous period of the same length (used for «مقابل الفترة السابقة»). */
export function previousPeriod(p: ReportPeriod): ReportPeriod {
  const n = daysBetween(p.from, p.to);
  return { kind: p.kind, from: addDays(p.from, -n), to: addDays(p.from, -1) };
}

/* ---------- due and arrears ---------- */

/**
 * What a family's schedule asks for inside the period: the lines dated in it,
 * each trimmed to what the net fees still allow (the same trim the schedule
 * status uses), so a schedule larger than the fees never inflates the report.
 */
export function dueInPeriod(
  lines: readonly ScheduleLine[],
  netMinor: number,
  period: Pick<ReportPeriod, "from" | "to">,
): number {
  return scheduleStatus(lines, netMinor, 0, period.to).lines.reduce(
    (s, l) => (inPeriod(l.dueDate, period) ? s + l.effectiveMinor : s),
    0,
  );
}

/** Cumulative arrears at `asOf`: expected up to it less what was paid up to it. */
export function arrearsAt(
  lines: readonly ScheduleLine[],
  netMinor: number,
  paidUpToMinor: number,
  asOf: IsoDate,
): number {
  return scheduleStatus(lines, netMinor, paidUpToMinor, asOf).overdueMinor;
}

/* ---------- collected ---------- */

export type LedgerRow = Pick<
  CashMovement,
  "branchId" | "currency" | "kind" | "amountMinor" | "occurredOn" | "sourceId"
>;

/** + receipts, − cancelled receipts, − refunds: what the school collected. */
export function collectedSign(kind: LedgerRow["kind"]): 1 | -1 | 0 {
  if (kind === "payment") return 1;
  if (kind === "payment_reversal" || kind === "refund") return -1;
  return 0;
}

/** + expenses, − cancelled expenses. */
export function spentSign(kind: LedgerRow["kind"]): 1 | -1 | 0 {
  if (kind === "expense") return 1;
  if (kind === "expense_reversal") return -1;
  return 0;
}

const keyOf = (branchId: Id, currency: CurrencyCode) => `${branchId}|${currency}`;

/** Net collected and spent per (branch, currency) over the period. */
export function ledgerTotals(
  rows: readonly LedgerRow[],
  period: Pick<ReportPeriod, "from" | "to">,
): Map<string, { collectedMinor: number; spentMinor: number }> {
  const out = new Map<string, { collectedMinor: number; spentMinor: number }>();
  for (const m of rows) {
    if (!inPeriod(m.occurredOn, period)) continue;
    const c = collectedSign(m.kind);
    const s = spentSign(m.kind);
    if (c === 0 && s === 0) continue;
    const k = keyOf(m.branchId, m.currency);
    const t = out.get(k) ?? { collectedMinor: 0, spentMinor: 0 };
    t.collectedMinor += c * m.amountMinor;
    t.spentMinor += s * m.amountMinor;
    out.set(k, t);
  }
  return out;
}

/* ---------- collected vs due ---------- */

export type BranchRef = { id: Id; name: string; currency: CurrencyCode };

/** One family-year schedule, read for the report. */
export type DueFact = {
  branchId: Id;
  currency: CurrencyCode;
  dueMinor: number;
  arrearsMinor: number;
};

export type CollectionRow = {
  branchId: Id;
  branchName: string;
  currency: CurrencyCode;
  dueMinor: number;
  collectedMinor: number;
  /** due − collected: above 0 is still to collect, below 0 collected more than was due. */
  differenceMinor: number;
  arrearsMinor: number;
};

export type CurrencyTotal = {
  currency: CurrencyCode;
  dueMinor: number;
  collectedMinor: number;
  differenceMinor: number;
  arrearsMinor: number;
};

/** One row per branch, in the order given. */
export function collectionRows(
  branches: readonly BranchRef[],
  facts: readonly DueFact[],
  ledger: ReturnType<typeof ledgerTotals>,
): CollectionRow[] {
  return branches.map((b) => {
    const mine = facts.filter(
      (f) => f.branchId === b.id && f.currency === b.currency,
    );
    const dueMinor = mine.reduce((s, f) => s + f.dueMinor, 0);
    const arrearsMinor = mine.reduce((s, f) => s + f.arrearsMinor, 0);
    const collectedMinor =
      ledger.get(keyOf(b.id, b.currency))?.collectedMinor ?? 0;
    return {
      branchId: b.id,
      branchName: b.name,
      currency: b.currency,
      dueMinor,
      collectedMinor,
      differenceMinor: dueMinor - collectedMinor,
      arrearsMinor,
    };
  });
}

/** Totals per currency, never across currencies. */
export function totalsByCurrency(
  rows: readonly Pick<
    CollectionRow,
    "currency" | "dueMinor" | "collectedMinor" | "arrearsMinor"
  >[],
): CurrencyTotal[] {
  const by = new Map<CurrencyCode, CurrencyTotal>();
  for (const r of rows) {
    const t = by.get(r.currency) ?? {
      currency: r.currency,
      dueMinor: 0,
      collectedMinor: 0,
      differenceMinor: 0,
      arrearsMinor: 0,
    };
    t.dueMinor += r.dueMinor;
    t.collectedMinor += r.collectedMinor;
    t.arrearsMinor += r.arrearsMinor;
    t.differenceMinor = t.dueMinor - t.collectedMinor;
    by.set(r.currency, t);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/* ---------- expenses by category ---------- */

export type CategoryOf = (expenseId: Id) => { id: Id; name: string } | null;

export type ExpenseSlice = {
  categoryId: Id;
  name: string;
  amountMinor: number;
  /** Share of the currency's expenses, one decimal (display only). */
  percent: number;
};

export type ExpenseBreakdown = {
  currency: CurrencyCode;
  totalMinor: number;
  slices: ExpenseSlice[];
};

export const UNCATEGORIZED = { id: "uncategorized", name: "بلا تصنيف" };

/** Expenses of the period per category, per currency, largest first. */
export function expenseBreakdown(
  rows: readonly Omit<LedgerRow, "branchId">[],
  period: Pick<ReportPeriod, "from" | "to">,
  categoryOf: CategoryOf,
): ExpenseBreakdown[] {
  const by = new Map<
    CurrencyCode,
    Map<Id, { name: string; amountMinor: number }>
  >();
  for (const m of rows) {
    const sign = spentSign(m.kind);
    if (sign === 0 || !inPeriod(m.occurredOn, period)) continue;
    const cat = (m.sourceId && categoryOf(m.sourceId)) || UNCATEGORIZED;
    const cats = by.get(m.currency) ?? new Map();
    const row = cats.get(cat.id) ?? { name: cat.name, amountMinor: 0 };
    row.amountMinor += sign * m.amountMinor;
    cats.set(cat.id, row);
    by.set(m.currency, cats);
  }
  return [...by]
    .map(([currency, cats]) => {
      const live = [...cats]
        .map(([categoryId, r]) => ({ categoryId, ...r }))
        .filter((r) => r.amountMinor !== 0)
        .sort((a, b) => b.amountMinor - a.amountMinor);
      const totalMinor = live.reduce((s, r) => s + r.amountMinor, 0);
      return {
        currency,
        totalMinor,
        slices: live.map((r) => ({
          ...r,
          percent:
            totalMinor > 0
              ? Math.round((r.amountMinor * 1000) / totalMinor) / 10
              : 0,
        })),
      };
    })
    .filter((b) => b.slices.length > 0)
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/* ---------- cash-basis net ---------- */

export type CashNetRow = {
  branchId: Id;
  branchName: string;
  currency: CurrencyCode;
  collectedMinor: number;
  spentMinor: number;
  netMinor: number;
};

/**
 * Net on a cash basis = collected − expenses. It leaves out what is due and
 * not yet collected, so it is a cash figure and never a profit statement.
 */
export function cashNetRows(
  branches: readonly BranchRef[],
  ledger: ReturnType<typeof ledgerTotals>,
): CashNetRow[] {
  return branches.map((b) => {
    const t = ledger.get(keyOf(b.id, b.currency));
    const collectedMinor = t?.collectedMinor ?? 0;
    const spentMinor = t?.spentMinor ?? 0;
    return {
      branchId: b.id,
      branchName: b.name,
      currency: b.currency,
      collectedMinor,
      spentMinor,
      netMinor: collectedMinor - spentMinor,
    };
  });
}

export const CASH_NET_NOTE =
  "هذا صافٍ على أساس نقدي: المحصّل ناقص المصروفات. لا يشمل المستحق الذي لم يُحصَّل بعد.";

export function netTotalsByCurrency(
  rows: readonly CashNetRow[],
): Omit<CashNetRow, "branchId" | "branchName">[] {
  const by = new Map<CurrencyCode, Omit<CashNetRow, "branchId" | "branchName">>();
  for (const r of rows) {
    const t = by.get(r.currency) ?? {
      currency: r.currency,
      collectedMinor: 0,
      spentMinor: 0,
      netMinor: 0,
    };
    t.collectedMinor += r.collectedMinor;
    t.spentMinor += r.spentMinor;
    t.netMinor = t.collectedMinor - t.spentMinor;
    by.set(r.currency, t);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/* ---------- oversight (discounts, cancellations, corrections) ---------- */

export type OversightKind =
  | "receipt_cancelled"
  | "refund"
  | "backdated"
  | "day_reopened"
  | "expense_cancelled"
  | "cash_shortage"
  | "cash_surplus";

export const oversightKindLabels: Record<OversightKind, string> = {
  receipt_cancelled: "إلغاء إيصال",
  refund: "استرداد",
  backdated: "إيصال بتاريخ سابق",
  day_reopened: "إعادة فتح يوم",
  expense_cancelled: "إلغاء مصروف",
  cash_shortage: "عجز في الصندوق",
  cash_surplus: "زيادة في الصندوق",
};

export type OversightEventFacts = {
  kind: OversightKind;
  /** Receipt or expense of a day that was already closed. */
  afterClosing: boolean;
};

/**
 * What an audit entry means for oversight, or null when it is not one. The
 * cash difference of a closing is read from the entry itself.
 */
export function classifyAudit(entry: {
  action: string;
  after: Record<string, unknown> | null;
}): OversightEventFacts | null {
  switch (entry.action) {
    case "payment.cancel":
      return { kind: "receipt_cancelled", afterClosing: false };
    case "payment.cancel_after_closing":
      return { kind: "receipt_cancelled", afterClosing: true };
    case "payment.refund":
      return { kind: "refund", afterClosing: false };
    case "payment.backdate":
      return { kind: "backdated", afterClosing: false };
    case "cash.reopen":
      return { kind: "day_reopened", afterClosing: false };
    case "expense.cancel":
      return { kind: "expense_cancelled", afterClosing: false };
    case "expense.cancel_after_closing":
      return { kind: "expense_cancelled", afterClosing: true };
    case "cash.close": {
      const diff = entry.after?.differenceMinor;
      if (typeof diff !== "number" || diff === 0) return null;
      return {
        kind: diff < 0 ? "cash_shortage" : "cash_surplus",
        afterClosing: false,
      };
    }
    default:
      return null;
  }
}

/** The audit actions that can be an oversight event (to filter the log). */
export const OVERSIGHT_ACTIONS: readonly string[] = [
  "payment.cancel",
  "payment.cancel_after_closing",
  "payment.refund",
  "payment.backdate",
  "cash.reopen",
  "expense.cancel",
  "expense.cancel_after_closing",
  "cash.close",
];

/** What a discount was, as the report counts it (a person granted it). */
export const REPORTED_DISCOUNT_KINDS = [
  "sibling",
  "staff_child",
  "scholarship",
  "manual",
  "withdrawal_waiver",
] as const;

/** Discount as a share of the fee it was taken from, one decimal (display). */
export const discountPercentOf = (discountMinor: number, grossMinor: number) =>
  grossMinor > 0 ? Math.round((discountMinor * 1000) / grossMinor) / 10 : 0;

export type GroupTotal = {
  key: string;
  label: string;
  currency: CurrencyCode;
  count: number;
  totalMinor: number;
};

/** Count and sum per (group, currency), largest first. */
export function groupTotals<T extends { currency: CurrencyCode; amountMinor: number }>(
  rows: readonly T[],
  keyOfRow: (r: T) => { key: string; label: string },
): GroupTotal[] {
  const by = new Map<string, GroupTotal>();
  for (const r of rows) {
    const { key, label } = keyOfRow(r);
    const k = `${key}|${r.currency}`;
    const t = by.get(k) ?? {
      key,
      label,
      currency: r.currency,
      count: 0,
      totalMinor: 0,
    };
    t.count += 1;
    t.totalMinor += r.amountMinor;
    by.set(k, t);
  }
  return [...by.values()].sort(
    (a, b) =>
      a.currency.localeCompare(b.currency) || b.totalMinor - a.totalMinor,
  );
}
