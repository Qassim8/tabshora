/**
 * «تحصيل الشهر» (DEC-032): who to ask for money now. A family is on the list
 * when it owes something from its payment dates (DEC-026) that is already
 * late, or falls due before the month ends. Pure: the service gathers the
 * schedule, the net and the paid, and these rules decide.
 */
import type {
  CurrencyCode,
  Id,
  IsoDate,
  IsoDateTime,
  MonthCollectionFilter,
  MonthCollectionRow,
  ScheduleLine,
} from "./schemas";
import { scheduleStatus } from "./finance";

/** First and last day of the month `today` is in. */
export function monthBounds(today: IsoDate): { from: IsoDate; to: IsoDate } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    from: `${String(y).padStart(4, "0")}-${pad(m)}-01`,
    to: `${String(y).padStart(4, "0")}-${pad(m)}-${pad(last)}`,
  };
}

export type MonthDue = {
  /** Already late: expected up to today minus paid (cumulative, DEC-026). */
  lateMinor: number;
  /** Still to fall due after today, before the month ends. */
  thisMonthMinor: number;
  /** The oldest late payment date. */
  oldestLateDate: IsoDate | null;
  /** The first date after today in this month that still has something due. */
  nextDueDate: IsoDate | null;
  /** Some payment date of this month still has something left on it. */
  dueThisMonth: boolean;
};

export function monthDue(
  lines: readonly ScheduleLine[],
  netMinor: number,
  paidMinor: number,
  today: IsoDate,
): MonthDue {
  const { from, to } = monthBounds(today);
  const status = scheduleStatus(lines, netMinor, paidMinor, today);
  const open = status.lines.filter((l) => l.remainingMinor > 0);
  const late = open.filter((l) => l.state === "overdue");
  const soon = open.filter((l) => l.dueDate > today && l.dueDate <= to);
  return {
    lateMinor: status.overdueMinor,
    thisMonthMinor: soon.reduce((s, l) => s + l.remainingMinor, 0),
    oldestLateDate: late[0]?.dueDate ?? null,
    nextDueDate: soon[0]?.dueDate ?? null,
    dueThisMonth: open.some((l) => l.dueDate >= from && l.dueDate <= to),
  };
}

type RowFacts = {
  familyAccountId: Id;
  currency: CurrencyCode;
  guardianName: string;
  guardianPhone: string;
  childrenCount: number;
  due: MonthDue;
  lastReminderAt: IsoDateTime | null;
  lastReminderByName: string | null;
};

/**
 * The row, or null when the family owes nothing now. The amount to ask for
 * is the late amount when there is one, else what falls due this month:
 * the figure the reminder message quotes.
 */
export function monthRow(f: RowFacts): MonthCollectionRow | null {
  const { due } = f;
  if (due.lateMinor <= 0 && due.thisMonthMinor <= 0) return null;
  return {
    key: `${f.familyAccountId}:${f.currency}`,
    familyAccountId: f.familyAccountId,
    guardianName: f.guardianName,
    guardianPhone: f.guardianPhone,
    childrenCount: f.childrenCount,
    currency: f.currency,
    askMinor: due.lateMinor > 0 ? due.lateMinor : due.thisMonthMinor,
    late: due.lateMinor > 0,
    lateMinor: due.lateMinor,
    thisMonthMinor: due.thisMonthMinor,
    oldestLateDate: due.oldestLateDate,
    nextDueDate: due.nextDueDate,
    dueThisMonth: due.dueThisMonth,
    lastReminderAt: f.lastReminderAt,
    lastReminderByName: f.lastReminderByName,
  };
}

/** «هذا الشهر» = a payment date in this month; «متأخر» = late; «الكل». */
export function matchesMonthFilter(
  row: Pick<MonthCollectionRow, "late" | "dueThisMonth">,
  filter: MonthCollectionFilter,
): boolean {
  if (filter === "late") return row.late;
  if (filter === "month") return row.dueThisMonth;
  return true;
}

/**
 * The longest overdue first; then those with something falling due, soonest
 * first; ties by name, so the order never jumps.
 */
export function sortMonthRows(
  rows: readonly MonthCollectionRow[],
): MonthCollectionRow[] {
  const rank = (r: MonthCollectionRow) => (r.late ? 0 : 1);
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.oldestLateDate ?? "9999").localeCompare(b.oldestLateDate ?? "9999") ||
      (a.nextDueDate ?? "9999").localeCompare(b.nextDueDate ?? "9999") ||
      a.guardianName.localeCompare(b.guardianName, "ar"),
  );
}

export const monthFilterCounts = (rows: readonly MonthCollectionRow[]) => ({
  month: rows.filter((r) => matchesMonthFilter(r, "month")).length,
  late: rows.filter((r) => matchesMonthFilter(r, "late")).length,
  all: rows.length,
});

export const MONTH_FILTER_LABELS: Record<MonthCollectionFilter, string> = {
  month: "هذا الشهر",
  late: "متأخر",
  all: "الكل",
};
