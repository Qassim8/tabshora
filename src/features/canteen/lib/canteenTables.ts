/**
 * «تقرير المقصف» as plain tables (DEC-050): the same ones on screen, on the
 * A4 page and in Excel. One pair per currency.
 */
import type {
  MoneyCell,
  ReportTable,
} from "@/features/reports/lib/reportTables";
import { canteenRowTitle, type CanteenPeriod } from "@/shared/canteen";
import { formatDateAr } from "@/shared/dates";
import type {
  CanteenReport,
  CanteenTotals,
  Id,
  IsoDate,
} from "@/shared/schemas";

/** The address of the report of one period. */
export const canteenReportPath = (kind: CanteenPeriod, on: IsoDate): string =>
  `/canteen?tab=report&p=${kind}&on=${on}`;

const figuresOf = (t: CanteenTotals): MoneyCell[] =>
  [
    t.paperMinor,
    t.coinsMinor,
    t.revenueMinor,
    t.purchasesMinor,
    t.netMinor,
  ].map((minor) => ({ minor, currency: t.currency }));

/** Each day or month, then the total; a row opens its own report. */
export function breakdownTables(r: CanteenReport): ReportTable[] {
  const several = r.totals.length > 1;
  return r.totals.map((t) => ({
    id: `breakdown-${t.currency}`,
    title: several ? `التفصيل (${t.currency})` : "التفصيل",
    currency: t.currency,
    headers: [
      r.step === "month" ? "الشهر" : "اليوم",
      "الورق",
      "الحديد",
      "إجمالي الإيراد",
      "المشتريات",
      "صافي الربح",
    ],
    numeric: [false, true, true, true, true, true],
    rows:
      t.rows.length === 0
        ? []
        : [
            ...t.rows.map((row) => ({
              cells: [
                {
                  text: canteenRowTitle(r.step, row.start),
                  to: canteenReportPath(r.step, row.start),
                },
                ...figuresOf(row),
              ],
            })),
            { cells: ["المجموع", ...figuresOf(t)], strong: true },
          ],
  }));
}

/** The invoices, day by day; nothing when the rows are months. */
export function purchaseTables(
  r: CanteenReport,
  /** Names the branch of an invoice when several are shown. */
  branchName: ((id: Id) => string) | null,
): ReportTable[] {
  const several = r.totals.length > 1;
  return r.totals.flatMap((t) => {
    const own = r.purchases.filter((p) => p.currency === t.currency);
    if (own.length === 0) return [];
    return [
      {
        id: `purchases-${t.currency}`,
        title: several
          ? `فواتير المشتريات (${t.currency})`
          : "فواتير المشتريات",
        currency: t.currency,
        headers: [
          "اليوم",
          "البيان",
          ...(branchName ? ["الفرع"] : []),
          "المبلغ",
        ],
        numeric: [false, false, ...(branchName ? [false] : []), true],
        rows: [
          ...own.map((p) => ({
            cells: [
              formatDateAr(p.date),
              p.description,
              ...(branchName ? [branchName(p.branchId)] : []),
              { minor: p.amountMinor, currency: p.currency },
            ],
          })),
          {
            cells: [
              "المجموع",
              `عدد الفواتير: ${t.purchaseCount}`,
              ...(branchName ? [""] : []),
              { minor: t.purchasesMinor, currency: t.currency },
            ],
            strong: true,
          },
        ],
      },
    ];
  });
}
