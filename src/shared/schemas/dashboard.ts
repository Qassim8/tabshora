/**
 * The figures of «الرئيسية» (DEC-051): each block is its own read, so a user
 * asks only for what their work needs. Money is per currency, never summed
 * across them.
 */
import { z } from "zod";
import { AuditLog } from "./access";
import { CurrencyCode, Id, IsoDate } from "./common";
import { PaymentMethod } from "./fees";
import { ExpenseSlice } from "./reports";

const YearMonth = z.string().regex(/^\d{4}-\d{2}$/);

export const MoneyFigures = z.object({
  currency: CurrencyCode,
  /** Collected = receipts − cancelled − given back, by the ledger's date. */
  todayMinor: z.int(),
  monthMinor: z.int(),
  /** The same days of the month before (the 1st up to today's day). */
  lastMonthMinor: z.int(),
  /** The payment dates of the month (DEC-026), and what is late up to today. */
  dueMinor: z.int(),
  arrearsMinor: z.int(),
  spentMinor: z.int(),
  /** Cash basis: collected − spent this month. */
  netMinor: z.int(),
  /** The last fourteen days up to today, oldest first. */
  daily: z.array(z.object({ date: IsoDate, amountMinor: z.int() })),
  /** The twelve months up to this one, oldest first. */
  monthly: z.array(
    z.object({
      month: YearMonth,
      collectedMinor: z.int(),
      spentMinor: z.int(),
    }),
  ),
  /** How this month's money came in, largest first. */
  methods: z.array(z.object({ method: PaymentMethod, amountMinor: z.int() })),
  /** This month's expenses by category, largest first. */
  expenses: z.array(ExpenseSlice),
});
export type MoneyFigures = z.infer<typeof MoneyFigures>;

export const MoneyDashboard = z.object({
  today: IsoDate,
  month: YearMonth,
  currencies: z.array(MoneyFigures),
});
export type MoneyDashboard = z.infer<typeof MoneyDashboard>;

export const StudentsDashboard = z.object({
  today: IsoDate,
  active: z.int().min(0),
  boys: z.int().min(0),
  girls: z.int().min(0),
  /** Active now, and in no year before this one. */
  fresh: z.int().min(0),
  withdrawn: z.int().min(0),
  sections: z.int().min(0),
  /** Enrolled on the last day of each month of the year up to today. */
  byMonth: z.array(z.object({ month: YearMonth, count: z.int().min(0) })),
  /** In the school's order; grades with no student are left out. */
  byGrade: z.array(
    z.object({
      gradeId: Id,
      name: z.string(),
      boys: z.int().min(0),
      girls: z.int().min(0),
    }),
  ),
});
export type StudentsDashboard = z.infer<typeof StudentsDashboard>;

export const ActivityDashboard = z.object({
  /** «oversight»: cancellations, refunds and back-dated receipts alone. */
  kind: z.enum(["oversight", "all"]),
  items: z.array(
    AuditLog.pick({
      id: true,
      at: true,
      action: true,
      entityType: true,
      entityId: true,
      reason: true,
    }).extend({ actorName: z.string() }),
  ),
});
export type ActivityDashboard = z.infer<typeof ActivityDashboard>;
