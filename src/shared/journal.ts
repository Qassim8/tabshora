/**
 * Pure rules of «المحاسبة» (DEC-048), used by the mock and the server. An
 * entry is a ledger row said in debit and credit: money coming in debits
 * where it went (the drawer, the bank) and credits what it was for; money
 * going out is the other way round. Nothing is stored twice.
 */
import {
  asOfOf,
  collectedSign,
  expenseBreakdown,
  inPeriod,
  spentSign,
  type ReportPeriod,
} from "./reports";
import type { CategoryRef } from "./cashDay";
import type {
  AccountingFigures,
  CashMovement,
  CashMovementKind,
  CurrencyCode,
  Id,
  IsoDate,
  JournalAccount,
  JournalEntry,
  JournalEntryType,
  PaymentMethod,
} from "./schemas";

/** The ledger kinds behind each type of the filter. */
export const JOURNAL_KINDS: Record<
  JournalEntryType,
  readonly CashMovementKind[]
> = {
  fee_collection: ["payment"],
  fee_cancellation: ["payment_reversal"],
  fee_refund: ["refund"],
  expense: ["expense"],
  expense_cancellation: ["expense_reversal"],
  other: ["opening", "adjustment"],
};

export const journalTypeOf = (kind: CashMovementKind): JournalEntryType => {
  for (const [type, kinds] of Object.entries(JOURNAL_KINDS))
    if (kinds.includes(kind)) return type as JournalEntryType;
  return "other";
};

/** `JE-{year}-{last ten digits of the id}`; the server searches the same text in SQL. */
export const journalNumber = (id: Id, date: IsoDate): string =>
  `JE-${date.slice(0, 4)}-${id.replaceAll("-", "").slice(-10).toUpperCase()}`;

/** Where money of this method sits; a payroll deduction is in neither place. */
export function moneyAccount(method: PaymentMethod): JournalAccount {
  if (method === "cash") return { kind: "cash", name: "الصندوق" };
  if (method === "payroll_deduction")
    return { kind: "payroll", name: "خصم من الرواتب" };
  return { kind: "bank", name: "البنك والتحويلات" };
}

export type JournalSource = {
  payment?: { id: Id; number: string | null; payerName: string | null };
  expense?: { description: string; categoryName: string };
  createdByName: string;
};

export function journalEntry(
  m: CashMovement,
  source: JournalSource,
): JournalEntry {
  const type = journalTypeOf(m.kind);
  const { payment, expense } = source;
  const money = moneyAccount(m.method);
  const purpose: JournalAccount =
    m.sourceType === "payment"
      ? { kind: "fees", name: "رسوم الطلاب" }
      : m.sourceType === "expense"
        ? { kind: "expense", name: expense?.categoryName || "بلا تصنيف" }
        : { kind: "other", name: "أخرى" };
  const payer = payment?.payerName;
  const description: Record<JournalEntryType, string> = {
    fee_collection: payer ? `دفعة من ${payer}` : "دفعة رسوم",
    fee_cancellation: payer ? `إلغاء إيصال ${payer}` : "إلغاء إيصال",
    fee_refund: payer ? `استرداد إلى ${payer}` : "استرداد رسوم",
    expense: expense?.description ?? "مصروف",
    expense_cancellation: `إلغاء مصروف: ${expense?.description ?? ""}`,
    other: "مبلغ في الصندوق",
  };
  const incoming = m.direction === "in";
  return {
    id: m.id,
    number: journalNumber(m.id, m.occurredOn),
    date: m.occurredOn,
    at: m.createdAt,
    type,
    debit: incoming ? money : purpose,
    credit: incoming ? purpose : money,
    amountMinor: m.amountMinor,
    currency: m.currency,
    method: m.method,
    description: description[type],
    reference: payment?.number ?? null,
    branchId: m.branchId,
    createdByName: source.createdByName,
    sourceId: m.sourceId,
    paymentId: payment?.id ?? null,
  };
}

/* ---------- the overview ---------- */

/** Ledger money, one row or many of the same day and purpose added up. */
export type LedgerFact = Pick<
  CashMovement,
  "currency" | "kind" | "direction" | "method" | "amountMinor" | "occurredOn"
> & { category: CategoryRef | null };

const MONTHS_SHOWN = 12;

/** The `count` months ending with the month of `date`, oldest first. */
export function monthsEndingAt(date: IsoDate, count = MONTHS_SHOWN): string[] {
  const [y = 0, m = 1] = date.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const n = y * 12 + (m - 1) - (count - 1 - i);
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
  });
}

/** One block per currency, in the order given, then any other the ledger holds. */
export function accountingFigures(input: {
  period: Pick<ReportPeriod, "from" | "to">;
  today: IsoDate;
  /** The branches' currencies: shown even when nothing happened. */
  currencies: readonly CurrencyCode[];
  /** Everything up to today, not the period alone (the bank is cumulative). */
  facts: readonly LedgerFact[];
  handedOver: readonly { currency: CurrencyCode; amountMinor: number }[];
}): AccountingFigures[] {
  const { period, today, facts } = input;
  const months = monthsEndingAt(asOfOf({ kind: "custom", ...period }, today));
  const currencies = new Set([
    ...input.currencies,
    ...facts.map((f) => f.currency),
  ]);
  return [...currencies].map((currency) => {
    const own = facts.filter((f) => f.currency === currency);
    const monthly = new Map(
      months.map((month) => [
        month,
        { month, collectedMinor: 0, spentMinor: 0 },
      ]),
    );
    let collectedMinor = 0;
    let spentMinor = 0;
    let bankMinor = 0;
    for (const f of own) {
      const collected = collectedSign(f.kind) * f.amountMinor;
      const spent = spentSign(f.kind) * f.amountMinor;
      if (inPeriod(f.occurredOn, period)) {
        collectedMinor += collected;
        spentMinor += spent;
      }
      const month = monthly.get(f.occurredOn.slice(0, 7));
      if (month) {
        month.collectedMinor += collected;
        month.spentMinor += spent;
      }
      if (f.occurredOn <= today && moneyAccount(f.method).kind === "bank")
        bankMinor += f.direction === "in" ? f.amountMinor : -f.amountMinor;
    }
    const names = new Map(
      own.flatMap((f) => (f.category ? [[f.category.id, f.category]] : [])),
    );
    const [breakdown] = expenseBreakdown(
      own.map((f) => ({ ...f, sourceId: f.category?.id ?? null })),
      period,
      (id) => names.get(id) ?? null,
    );
    return {
      currency,
      collectedMinor,
      spentMinor,
      netMinor: collectedMinor - spentMinor,
      bankMinor,
      handedOverMinor: input.handedOver
        .filter((h) => h.currency === currency)
        .reduce((s, h) => s + h.amountMinor, 0),
      monthly: [...monthly.values()],
      expenses: breakdown?.slices ?? [],
    };
  });
}
