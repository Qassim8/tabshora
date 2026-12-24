import { BarList } from "@/components/charts/BarList";
import { ColumnsChart } from "@/components/charts/ColumnsChart";
import { MoneyText } from "@/components/ui/money-text";
import { monthNameAr } from "@/shared/dates";
import { fromMinor, money } from "@/shared/money";
import type { AccountingFigures } from "@/shared/schemas";

type Month = AccountingFigures["monthly"][number];

const COLLECTED = "var(--chart-1)";
const SPENT = "var(--chart-2)";

/** Collected and spent, month by month; the oldest month at the right. */
export function MonthlyChart({
  months,
  currency,
}: {
  months: readonly Month[];
  currency: string;
}) {
  return (
    <ColumnsChart
      className="h-72"
      caption="المحصّل والمصروف شهرياً"
      rowHeader="الشهر"
      series={[
        { label: "المحصّل", color: COLLECTED },
        { label: "المصروف", color: SPENT },
      ]}
      columns={months.map((m) => ({
        id: m.month,
        label: monthNameAr(m.month),
        title: monthNameAr(m.month, true),
        values: [m.collectedMinor, m.spentMinor],
      }))}
      format={(minor) => <MoneyText value={money(minor, currency)} />}
      toAxis={(minor) => Number(fromMinor(minor, currency))}
      emptyText="لا شيء في هذه الأشهر."
    />
  );
}

/** What was spent on, the largest first: one bar and its amount per category. */
export function ExpenseBars({
  slices,
  currency,
}: {
  slices: AccountingFigures["expenses"];
  currency: string;
}) {
  if (slices.length === 0)
    return (
      <p className="rounded-lg border border-dashed p-4 text-muted-foreground">
        لا مصروفات في هذه الفترة.
      </p>
    );
  return (
    <BarList
      // A bar is its share of everything spent, so the largest is not full.
      max={slices.reduce((s, x) => s + Math.max(0, x.amountMinor), 0)}
      parts={[{ color: SPENT }]}
      rows={slices.map((s) => ({
        id: s.categoryId,
        label: s.name,
        value: <MoneyText value={money(s.amountMinor, currency)} />,
        note: `${s.percent}%`,
        amounts: [s.amountMinor],
      }))}
    />
  );
}
