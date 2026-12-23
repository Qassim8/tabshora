/**
 * Pure rules of the cash day and its closing (DEC-030). No I/O and no stored
 * balance: the expected cash is always computed from the ledger, and only a
 * closing freezes it. Only `method = cash` is money in the drawer; transfers,
 * cards and payroll deductions are listed as «غير نقدي» and never counted.
 */
import { formatDateAr } from "./dates";
import { paymentMethodLabels } from "./labels";
import { can } from "./permissions";
import type {
  CashDayClosing,
  CashDayEntry,
  CashDaySummary,
  CashMovement,
  CurrencyCode,
  Expense,
  Grant,
  Id,
  IsoDate,
  PaymentMethod,
} from "./schemas";

export type CashRow = Pick<
  CashMovement,
  | "id"
  | "direction"
  | "kind"
  | "method"
  | "amountMinor"
  | "occurredOn"
  | "sourceType"
  | "sourceId"
  | "reversesMovementId"
  | "createdAt"
>;
export type ClosingRow = Pick<
  CashDayClosing,
  "date" | "carriedMinor" | "reopenedAt"
>;

/** Shown when a cash entry is dated on a closed day. */
export const LOCKED_DAY_MESSAGE = "اليوم مقفل، سجّلها بتاريخ اليوم";
/** Shown when today itself is closed: nothing in cash until it is reopened. */
export const TODAY_CLOSED_MESSAGE =
  "صندوق اليوم مقفل؛ أعد فتحه أولاً لتسجيل مبلغ نقدي";

/** Why a collector cannot cancel a receipt of a closed day (shown on the disabled button). */
export const CANCEL_CLOSED_NOTE = "الإلغاء بعد الإقفال للمحاسب أو المالك";

/** The collector's day, in three states (DEC-031). */
export type DayState = "not_started" | "working" | "closed";

export function dayState(b: {
  todayClosed: boolean;
  hasActivity: boolean;
}): DayState {
  if (b.todayClosed) return "closed";
  return b.hasActivity ? "working" : "not_started";
}

export const isCash = (m: Pick<CashRow, "method">) => m.method === "cash";

const signed = (m: Pick<CashRow, "direction" | "amountMinor">) =>
  m.direction === "in" ? m.amountMinor : -m.amountMinor;

const sum = (rows: readonly Pick<CashRow, "amountMinor">[]) =>
  rows.reduce((s, r) => s + r.amountMinor, 0);

/** Closings in force (not reopened), oldest first. */
export function liveClosings<T extends ClosingRow>(
  closings: readonly T[],
): T[] {
  return closings
    .filter((c) => c.reopenedAt === null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function lastClosing<T extends ClosingRow>(
  closings: readonly T[],
): T | null {
  return liveClosings(closings).at(-1) ?? null;
}

/**
 * A cash entry may not land on this day: it is closed, or earlier than the
 * last closed day (a skipped day with no cash before a closed one).
 */
export function isCashDayLocked(
  date: IsoDate,
  closings: readonly ClosingRow[],
): boolean {
  const last = lastClosing(closings);
  return last !== null && date <= last.date;
}

/** Why a cash entry cannot be dated `date`, or null. */
export function cashDateBlocker(
  date: IsoDate,
  today: IsoDate,
  closings: readonly ClosingRow[],
): string | null {
  if (!isCashDayLocked(date, closings)) return null;
  return date === today && isCashDayLocked(today, closings)
    ? TODAY_CLOSED_MESSAGE
    : LOCKED_DAY_MESSAGE;
}

/**
 * The day's opening: what the last closing before it carried, plus the cash
 * of days after that closing still open (no stored balance).
 */
export function openingOf(
  date: IsoDate,
  movements: readonly CashRow[],
  closings: readonly ClosingRow[],
): number {
  const before = liveClosings(closings).filter((c) => c.date < date);
  const last = before.at(-1) ?? null;
  const open = movements.filter(
    (m) =>
      isCash(m) &&
      m.occurredOn < date &&
      (last === null || m.occurredOn > last.date),
  );
  return (last?.carriedMinor ?? 0) + open.reduce((s, m) => s + signed(m), 0);
}

/** Days with cash that are still to close, oldest first (up to today). */
export function daysToClose(
  today: IsoDate,
  movements: readonly CashRow[],
  closings: readonly ClosingRow[],
): IsoDate[] {
  const last = lastClosing(closings);
  const days = new Set(
    movements
      .filter(
        (m) =>
          isCash(m) &&
          m.occurredOn <= today &&
          (last === null || m.occurredOn > last.date),
      )
      .map((m) => m.occurredOn),
  );
  return [...days].sort();
}

/**
 * Why `date` cannot be closed now, or null. Days close once and in order;
 * a day with no cash needs no closing and is skipped, but an earlier day
 * with cash must be closed first.
 */
export function closeBlocker(input: {
  date: IsoDate;
  today: IsoDate;
  movements: readonly CashRow[];
  closings: readonly ClosingRow[];
}): string | null {
  const { date, today, movements, closings } = input;
  if (date > today) return "لا يُقفل يوم لم يأتِ بعد";
  const live = liveClosings(closings);
  if (live.some((c) => c.date === date)) return "هذا اليوم مقفل من قبل";
  const last = live.at(-1);
  if (last && date < last.date)
    return `آخر يوم مقفل ${formatDateAr(last.date)}؛ لا يُقفل يوم قبله`;
  const earlier = daysToClose(today, movements, closings).find((d) => d < date);
  if (earlier) return `أقفل يوم ${formatDateAr(earlier)} أولاً`;
  return null;
}

/**
 * What editing an expense leaves behind: each replaced movement and the
 * reversal that undid it (movements are append-only, DEC-038). They cancel
 * out on the same day in the same method, so the day neither lists nor
 * counts them; only the expense's last movement, and its cancellation if
 * there is one, says anything. A reversal whose original is not among `rows`
 * is a cancellation and stays.
 */
export function editedAwayIds(
  rows: readonly Pick<
    CashRow,
    "id" | "kind" | "sourceId" | "reversesMovementId" | "createdAt"
  >[],
): Set<Id> {
  const reversalOf = new Map<Id, Id>();
  const byExpense = new Map<Id, { id: Id; createdAt: string }[]>();
  for (const m of rows) {
    if (m.kind === "expense_reversal" && m.reversesMovementId)
      reversalOf.set(m.reversesMovementId, m.id);
    if (m.kind !== "expense" || !m.sourceId) continue;
    const own = byExpense.get(m.sourceId);
    if (own) own.push(m);
    else byExpense.set(m.sourceId, [m]);
  }
  const gone = new Set<Id>();
  for (const own of byExpense.values()) {
    if (own.length < 2) continue;
    const last =
      own.find((m) => !reversalOf.has(m.id)) ??
      [...own].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    for (const m of own) {
      const back = reversalOf.get(m.id);
      if (m === last || !back) continue;
      gone.add(m.id);
      gone.add(back);
    }
  }
  return gone;
}

export type CategoryRef = { id: Id; name: string };

/** «نقل» and « نقل » are one category name. */
export const sameCategoryName = (a: string, b: string): boolean => {
  const n = (x: string) => x.trim().replace(/\s+/g, " ").toLowerCase();
  return n(a) === n(b);
};

/** Who may edit / cancel this expense now: who recorded it while its day is open, or `expenses:cancel`. */
export function expenseRights(input: {
  expense: Pick<Expense, "status" | "branchId" | "createdBy">;
  dayClosed: boolean;
  grants: readonly Grant[];
  actorId: Id;
}): { canEdit: boolean; canCancel: boolean } {
  const { expense: e, dayClosed, grants, actorId } = input;
  if (e.status !== "recorded") return { canEdit: false, canCancel: false };
  const target = { branchId: e.branchId };
  const anyone = can(grants, "cancel", "expenses", target);
  const own =
    e.createdBy === actorId && can(grants, "update", "expenses", target);
  return {
    canEdit: !dayClosed && (own || anyone),
    canCancel: dayClosed ? anyone : own || anyone,
  };
}

/** Why someone else's expense is refused, and a closed day's one. */
export const EDIT_OWN_EXPENSE_ONLY = "يعدّل المصروفَ من سجّله، أو المحاسب";
export const CANCEL_CLOSED_EXPENSE =
  "أُقفل يوم هذا المصروف؛ يلغيه المحاسب أو المالك";

/** A line of the day in plain words; no «حركة» or «قيد» (DEC-028). */
export function cashDayEntry(
  m: Pick<
    CashMovement,
    | "id"
    | "createdAt"
    | "kind"
    | "direction"
    | "method"
    | "amountMinor"
    | "sourceType"
  >,
  source: {
    payment?: { id: Id; number: string | null; payerName: string | null };
    expense?: {
      row: Expense;
      categoryName: string;
      dayClosed: boolean;
      rights: { canEdit: boolean; canCancel: boolean };
    };
  },
): CashDayEntry {
  const base = {
    id: m.id,
    at: m.createdAt,
    kind: m.kind,
    direction: m.direction,
    method: m.method,
    amountMinor: signed(m),
    paymentId: null,
    expense: null,
  };
  if (m.sourceType === "payment") {
    const no = source.payment?.number ?? "";
    const title =
      m.kind === "payment_reversal"
        ? `إلغاء الإيصال ${no}`
        : m.kind === "refund"
          ? `استرداد من الإيصال ${no}`
          : `إيصال ${no}`;
    return {
      ...base,
      title,
      detail: source.payment?.payerName ?? null,
      paymentId: source.payment?.id ?? null,
    };
  }
  if (m.sourceType === "expense" && source.expense) {
    const { row, categoryName, dayClosed, rights } = source.expense;
    const cancelled = m.kind === "expense_reversal";
    return {
      ...base,
      title: `${cancelled ? "إلغاء مصروف" : "مصروف"}: ${categoryName}`,
      detail: row.description,
      expense: {
        ...row,
        categoryName,
        dayClosed,
        ...(cancelled ? { canEdit: false, canCancel: false } : rights),
      },
    };
  }
  return { ...base, title: paymentMethodLabels[m.method], detail: null };
}

/**
 * Everything the closing and its statement show for one day. `categoryOf`
 * names the category of an expense (by its id, the movement's sourceId).
 */
export function summarizeCashDay(input: {
  date: IsoDate;
  currency: CurrencyCode;
  movements: readonly CashRow[];
  closings: readonly ClosingRow[];
  categoryOf: (expenseId: Id) => CategoryRef | null;
}): CashDaySummary {
  const { date, currency, movements, closings, categoryOf } = input;
  const day = movements.filter((m) => m.occurredOn === date);
  const cash = day.filter(isCash);
  const of = (kind: CashRow["kind"]) => cash.filter((m) => m.kind === kind);
  const distinct = (rows: readonly CashRow[]) =>
    new Set(rows.map((m) => m.sourceId)).size;

  const receipts = of("payment");
  const cancelled = of("payment_reversal");
  const refunds = of("refund");
  const expenseRows = of("expense");
  const expenseBacks = of("expense_reversal");
  const known = new Set<CashRow["kind"]>([
    "payment",
    "payment_reversal",
    "refund",
    "expense",
    "expense_reversal",
  ]);
  const other = cash.filter((m) => !known.has(m.kind));

  const byCategory = new Map<Id, { name: string; amountMinor: number }>();
  const addTo = (m: CashRow, sign: 1 | -1) => {
    const c = (m.sourceId && categoryOf(m.sourceId)) || {
      id: "uncategorized",
      name: "بلا تصنيف",
    };
    const row = byCategory.get(c.id) ?? { name: c.name, amountMinor: 0 };
    row.amountMinor += sign * m.amountMinor;
    byCategory.set(c.id, row);
  };
  for (const m of expenseRows) addTo(m, 1);
  for (const m of expenseBacks) addTo(m, -1);
  const expensesMinor = sum(expenseRows) - sum(expenseBacks);

  const openingMinor = openingOf(date, movements, closings);
  const otherMinor = other.reduce((s, m) => s + signed(m), 0);
  const expectedMinor =
    openingMinor +
    sum(receipts) -
    sum(cancelled) -
    sum(refunds) -
    expensesMinor +
    otherMinor;

  const nonCash = new Map<
    PaymentMethod,
    { count: number; inMinor: number; outMinor: number }
  >();
  // Cash nets an edited expense by itself (sum − reversals); here in and out
  // are shown apart, so what the edit replaced is left out.
  const edited = editedAwayIds(movements);
  for (const m of day.filter((x) => !isCash(x) && !edited.has(x.id))) {
    const row = nonCash.get(m.method) ?? { count: 0, inMinor: 0, outMinor: 0 };
    row.count += 1;
    if (m.direction === "in") row.inMinor += m.amountMinor;
    else row.outMinor += m.amountMinor;
    nonCash.set(m.method, row);
  }

  return {
    date,
    currency,
    openingMinor,
    receipts: { count: distinct(receipts), amountMinor: sum(receipts) },
    cancelledReceipts: {
      count: distinct(cancelled),
      amountMinor: sum(cancelled),
    },
    refunds: { count: refunds.length, amountMinor: sum(refunds) },
    expenses: {
      count: Math.max(0, expenseRows.length - expenseBacks.length),
      amountMinor: expensesMinor,
      byCategory: [...byCategory]
        .map(([categoryId, r]) => ({ categoryId, ...r }))
        .filter((r) => r.amountMinor !== 0)
        .sort((a, b) => b.amountMinor - a.amountMinor),
    },
    otherMinor,
    expectedMinor,
    nonCash: [...nonCash].map(([method, r]) => ({ method, ...r })),
  };
}

/** Money in and out of the drawer this day (the «صندوق اليوم» card). */
export function cashInOut(s: CashDaySummary) {
  const other = s.otherMinor;
  return {
    inMinor: s.receipts.amountMinor + Math.max(0, other),
    outMinor:
      s.cancelledReceipts.amountMinor +
      s.refunds.amountMinor +
      s.expenses.amountMinor +
      Math.max(0, -other),
  };
}

export type ClosingFigures = {
  differenceMinor: number;
  carriedMinor: number;
  /** What the user must fix first, or null. */
  issue: string | null;
};

/**
 * The closing's own figures: difference = counted − expected (surplus above
 * 0, shortage below), carried to the next day = counted − handed over. A
 * difference needs a note; nothing handed over beyond what was counted.
 */
export function closingFigures(input: {
  expectedMinor: number;
  countedMinor: number;
  handedOverMinor: number;
  notes: string | null;
}): ClosingFigures {
  const { expectedMinor, countedMinor, handedOverMinor } = input;
  const differenceMinor = countedMinor - expectedMinor;
  const carriedMinor = countedMinor - handedOverMinor;
  let issue: string | null = null;
  if (countedMinor < 0) issue = "المبلغ المعدود لا يكون سالباً";
  else if (handedOverMinor < 0) issue = "المُسلَّم للإدارة لا يكون سالباً";
  else if (handedOverMinor > countedMinor)
    issue = "المُسلَّم للإدارة أكبر من المبلغ المعدود";
  else if (differenceMinor !== 0 && !input.notes?.trim())
    issue = "اكتب ملاحظة تشرح الفرق";
  return { differenceMinor, carriedMinor, issue };
}

/** Why this closing cannot be reopened, or null: only the last one, once. */
export function reopenBlocker(
  closing: ClosingRow,
  closings: readonly ClosingRow[],
): string | null {
  if (closing.reopenedAt !== null) return "أُعيد فتح هذا اليوم من قبل";
  if (liveClosings(closings).some((c) => c.date > closing.date))
    return "لا يُعاد فتح إلا آخر يوم مقفل";
  return null;
}
