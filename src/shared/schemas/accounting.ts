/**
 * Read models of «المحاسبة» (DEC-048): the journal and the overview. Neither
 * is a table: both are read from the append-only cash ledger, so they always
 * agree with the cash day and the reports.
 */
import { z } from "zod";
import { CurrencyCode, Id, IsoDate, IsoDateTime, paginated } from "./common";
import { PaymentMethod } from "./fees";
import { ExpenseSlice } from "./reports";

/** What an entry is; also the journal's filter. */
export const JournalEntryType = z.enum([
  "fee_collection",
  "fee_cancellation",
  "fee_refund",
  "expense",
  "expense_cancellation",
  "other",
]);
export type JournalEntryType = z.infer<typeof JournalEntryType>;

/** One side of an entry: where money is, or what it was for. */
export const JournalAccount = z.object({
  kind: z.enum(["cash", "bank", "payroll", "fees", "expense", "other"]),
  /** An expense account carries the name of its category. */
  name: z.string(),
});
export type JournalAccount = z.infer<typeof JournalAccount>;

export const JournalEntry = z.object({
  /** The ledger row it is read from. */
  id: Id,
  /** `JE-2026-…`, derived from the id: the same row always has the same number. */
  number: z.string(),
  date: IsoDate,
  at: IsoDateTime,
  type: JournalEntryType,
  debit: JournalAccount,
  credit: JournalAccount,
  amountMinor: z.int().positive(),
  currency: CurrencyCode,
  method: PaymentMethod,
  description: z.string(),
  /** The receipt's number, for fees. */
  reference: z.string().nullable(),
  branchId: Id,
  createdByName: z.string(),
  /** The receipt or expense behind it; entries of one source belong together. */
  sourceId: Id.nullable(),
  paymentId: Id.nullable(),
});
export type JournalEntry = z.infer<typeof JournalEntry>;

export const JournalPage = paginated(JournalEntry);
export type JournalPage = z.infer<typeof JournalPage>;

/** The figures of one currency; never summed across currencies. */
export const AccountingFigures = z.object({
  currency: CurrencyCode,
  /** In the period: receipts − cancelled − given back. */
  collectedMinor: z.int(),
  spentMinor: z.int(),
  /** Cash basis: collected − spent. */
  netMinor: z.int(),
  /** Up to today: transfers, cards and cheques in, less what was paid by transfer. */
  bankMinor: z.int(),
  /** Up to today: cash handed to the management at closings. */
  handedOverMinor: z.int(),
  /** The twelve months ending with the period (or today while it runs). */
  monthly: z.array(
    z.object({
      month: z.string().regex(/^\d{4}-\d{2}$/),
      collectedMinor: z.int(),
      spentMinor: z.int(),
    }),
  ),
  expenses: z.array(ExpenseSlice),
});
export type AccountingFigures = z.infer<typeof AccountingFigures>;

export const AccountingOverview = z.object({
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
  currencies: z.array(AccountingFigures),
});
export type AccountingOverview = z.infer<typeof AccountingOverview>;
