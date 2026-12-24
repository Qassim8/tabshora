import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { MoneyText } from "@/components/ui/money-text";
import { fromMinor, money } from "@/shared/money";
import type { AccountingFigures } from "@/shared/schemas";

type Month = AccountingFigures["monthly"][number];

const COLLECTED = "var(--chart-1)";
const SPENT = "var(--chart-2)";

const monthText = (month: string, year: boolean) =>
  new Intl.DateTimeFormat("ar-u-nu-latn-ca-gregory", {
    month: "long",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));

const compact = new Intl.NumberFormat("ar-u-nu-latn", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function Key({ color, children }: { color: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden
        className="size-3 rounded-sm"
        style={{ background: color }}
      />
      {children}
    </span>
  );
}

/** Collected and spent, month by month; the oldest month at the right. */
export function MonthlyChart({
  months,
  currency,
}: {
  months: readonly Month[];
  currency: string;
}) {
  if (months.every((m) => m.collectedMinor === 0 && m.spentMinor === 0))
    return (
      <p className="rounded-lg border border-dashed p-4 text-muted-foreground">
        لا شيء في هذه الأشهر.
      </p>
    );
  const major = (minor: number) => Number(fromMinor(minor, currency));
  // Newest first: laid out from the left, so time runs from the right.
  const data = months
    .map((m) => ({
      ...m,
      collected: major(m.collectedMinor),
      spent: major(m.spentMinor),
    }))
    .reverse();
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-small">
        <Key color={COLLECTED}>المحصّل</Key>
        <Key color={SPENT}>المصروف</Key>
      </div>
      {/* The table below says the same to a screen reader. */}
      <div aria-hidden className="h-72 w-full" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            barGap={2}
            barCategoryGap="25%"
            margin={{ top: 8, right: 0, left: 14, bottom: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="month"
              tickFormatter={(m: string) => monthText(m, false)}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
              interval="equidistantPreserveStart"
              minTickGap={8}
            />
            <YAxis
              orientation="right"
              width={56}
              // Isolated as RTL: the chart itself is laid out left to right.
              tickFormatter={(v: number) =>
                `\u2067${compact.format(v)}\u2069`
              }
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={(p) => <MonthTip {...p} currency={currency} />}
            />
            {/* Drawn from the left: «المحصّل» comes last to be read first. */}
            <Bar
              dataKey="spent"
              fill={SPENT}
              maxBarSize={24}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="collected"
              fill={COLLECTED}
              maxBarSize={24}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <CollapsibleSection title="عرض الأرقام في جدول">
        <div className="overflow-x-auto">
          <table className="w-full text-small">
            <caption className="sr-only">المحصّل والمصروف شهرياً</caption>
            <thead>
              <tr className="border-b text-muted-foreground">
                <th scope="col" className="py-2 pe-3 text-start font-medium">
                  الشهر
                </th>
                <th scope="col" className="py-2 pe-3 text-end font-medium">
                  المحصّل
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  المصروف
                </th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month} className="border-b last:border-0">
                  <th scope="row" className="py-2 pe-3 text-start font-normal">
                    {monthText(m.month, true)}
                  </th>
                  <td className="py-2 pe-3 text-end">
                    <MoneyText value={money(m.collectedMinor, currency)} />
                  </td>
                  <td className="py-2 text-end">
                    <MoneyText value={money(m.spentMinor, currency)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>
    </div>
  );
}

function MonthTip({
  active,
  payload,
  currency,
}: Pick<TooltipContentProps, "active" | "payload"> & { currency: string }) {
  const m = payload?.[0]?.payload as Month | undefined;
  if (!active || !m) return null;
  return (
    <div
      dir="rtl"
      className="grid gap-1 rounded-lg border bg-popover p-3 text-small text-popover-foreground shadow-md"
    >
      <p className="font-semibold">{monthText(m.month, true)}</p>
      <p className="flex items-center justify-between gap-4">
        <Key color={COLLECTED}>المحصّل</Key>
        <MoneyText value={money(m.collectedMinor, currency)} />
      </p>
      <p className="flex items-center justify-between gap-4">
        <Key color={SPENT}>المصروف</Key>
        <MoneyText value={money(m.spentMinor, currency)} />
      </p>
    </div>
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
    <ul className="grid gap-4">
      {slices.map((s) => (
        <li key={s.categoryId} className="grid gap-1.5">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-medium">{s.name}</span>
            <span className="flex items-baseline gap-2">
              <MoneyText
                value={money(s.amountMinor, currency)}
                className="font-semibold"
              />
              <span className="tabular text-small text-muted-foreground">
                {s.percent}%
              </span>
            </span>
          </span>
          <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full"
              style={{
                width: `${Math.min(100, Math.max(0, s.percent))}%`,
                background: SPENT,
              }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}
