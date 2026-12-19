/**
 * Read models of the reports (DEC-031): collected against due, expenses by
 * category, the cash-basis net, discounts and oversight. Amounts are minor
 * units with their currency; nothing is ever summed across currencies.
 */
import { z } from "zod";
import { CurrencyCode, Id, IsoDate, IsoDateTime } from "./common";
import { AdjustmentKind } from "./fees";

export const ReportPeriodInput = z.object({ from: IsoDate, to: IsoDate });
export type ReportPeriodInput = z.infer<typeof ReportPeriodInput>;

export const ReportContext = z.object({
  schoolName: z.string(),
  /** The branch picked, or «كل الفروع». */
  branchLabel: z.string(),
  from: IsoDate,
  to: IsoDate,
  /** Where cumulative figures (arrears) are read. */
  asOf: IsoDate,
  /** The day the report was drawn, in the school's zone. */
  generatedOn: IsoDate,
});
export type ReportContext = z.infer<typeof ReportContext>;

export const CollectionRow = z.object({
  branchId: Id,
  branchName: z.string(),
  currency: CurrencyCode,
  dueMinor: z.int(),
  collectedMinor: z.int(),
  differenceMinor: z.int(),
  arrearsMinor: z.int(),
});
export const CurrencyTotal = z.object({
  currency: CurrencyCode,
  dueMinor: z.int(),
  collectedMinor: z.int(),
  differenceMinor: z.int(),
  arrearsMinor: z.int(),
});
export const ExpenseSlice = z.object({
  categoryId: z.string(),
  name: z.string(),
  amountMinor: z.int(),
  percent: z.number(),
});
export const ExpenseBreakdown = z.object({
  currency: CurrencyCode,
  totalMinor: z.int(),
  slices: z.array(ExpenseSlice),
});
export const CashNetRow = z.object({
  branchId: Id,
  branchName: z.string(),
  currency: CurrencyCode,
  collectedMinor: z.int(),
  spentMinor: z.int(),
  netMinor: z.int(),
});
export const CashNetTotal = CashNetRow.omit({ branchId: true, branchName: true });

/** The three financial reports of one period. */
export const PeriodReport = z.object({
  context: ReportContext,
  collection: z.object({
    rows: z.array(CollectionRow),
    totals: z.array(CurrencyTotal),
  }),
  /** Empty when the cash module is off. */
  expenses: z.array(ExpenseBreakdown),
  net: z.object({
    rows: z.array(CashNetRow),
    totals: z.array(CashNetTotal),
  }),
});
export type PeriodReport = z.infer<typeof PeriodReport>;

/* ---------- oversight ---------- */

export const OversightKind = z.enum([
  "receipt_cancelled",
  "refund",
  "backdated",
  "day_reopened",
  "expense_cancelled",
  "cash_shortage",
  "cash_surplus",
]);

/** A line that opens something: the family, a receipt or the cash day. */
export const OversightLink = z.object({
  familyAccountId: Id.nullable(),
  paymentId: Id.nullable(),
  /** The cashbox and day, for cash lines. */
  cashboxId: Id.nullable(),
  date: IsoDate.nullable(),
});

export const OversightEvent = z.object({
  id: Id,
  kind: OversightKind,
  /** The receipt or expense belonged to a day that was already closed. */
  afterClosing: z.boolean(),
  at: IsoDateTime,
  date: IsoDate,
  actorId: Id,
  actorName: z.string(),
  branchId: Id.nullable(),
  branchName: z.string(),
  /** Receipt number, payer, expense text… in plain words. */
  title: z.string(),
  currency: CurrencyCode.nullable(),
  amountMinor: z.int().nullable(),
  reason: z.string().nullable(),
  link: OversightLink,
});
export type OversightEvent = z.infer<typeof OversightEvent>;

/** Who did something in the period: the people filter's choices. */
export const ReportPerson = z.object({ id: Id, fullName: z.string() });

export const OversightReport = z.object({
  context: ReportContext,
  people: z.array(ReportPerson),
  events: z.array(OversightEvent),
  counts: z.array(z.object({ kind: OversightKind, count: z.int() })),
});
export type OversightReport = z.infer<typeof OversightReport>;

export const DiscountRow = z.object({
  adjustmentId: Id,
  date: IsoDate,
  branchId: Id,
  familyAccountId: Id,
  payerName: z.string(),
  studentId: Id.nullable(),
  studentName: z.string(),
  kind: AdjustmentKind,
  /** Positive: the discount taken off. */
  amountMinor: z.int(),
  currency: CurrencyCode,
  /** Of the fee it was taken from, one decimal. */
  percentOfFees: z.number(),
  /** A ready discount (preset) rather than one typed by hand. */
  fromPreset: z.boolean(),
  grantedById: Id,
  grantedByName: z.string(),
  reason: z.string(),
});
export type DiscountRow = z.infer<typeof DiscountRow>;

export const GroupTotal = z.object({
  key: z.string(),
  label: z.string(),
  currency: CurrencyCode,
  count: z.int(),
  totalMinor: z.int(),
});

export const DiscountReport = z.object({
  context: ReportContext,
  people: z.array(ReportPerson),
  rows: z.array(DiscountRow),
  byGrantor: z.array(GroupTotal),
  byKind: z.array(GroupTotal),
});
export type DiscountReport = z.infer<typeof DiscountReport>;

/* ---------- the owner's home ---------- */

export const HomeCollection = z.object({
  currency: CurrencyCode,
  collectedTodayMinor: z.int(),
  collectedMonthMinor: z.int(),
  dueMonthMinor: z.int(),
  /** Cumulative, all years, up to today. */
  arrearsMinor: z.int(),
});

export const HomeBranchCash = z.object({
  branchId: Id,
  branchName: z.string(),
  cashboxId: Id,
  currency: CurrencyCode,
  /** Cash expected in the drawer now. */
  expectedMinor: z.int(),
  /** Days with cash not closed, before today. */
  unclosedDays: z.array(IsoDate),
  todayClosed: z.boolean(),
  /** The last closed day's difference (shortage < 0), 0 when none. */
  lastDifferenceMinor: z.int(),
  lastDifferenceDate: IsoDate.nullable(),
  /** Shortages and surpluses of closings in the last 30 days. */
  recentDifferences: z.int(),
});

export const OwnerHome = z.object({
  today: IsoDate,
  collection: z.array(HomeCollection),
  cash: z.array(HomeBranchCash),
  /** Empty without the oversight right. */
  events: z.array(OversightEvent),
});
export type OwnerHome = z.infer<typeof OwnerHome>;
export type HomeCollection = z.infer<typeof HomeCollection>;
export type HomeBranchCash = z.infer<typeof HomeBranchCash>;
