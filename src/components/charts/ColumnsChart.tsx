import type { ReactNode } from "react";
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
import { cn } from "@/lib/utils";
import { ChartKey } from "./ChartKey";

export type ChartSeries = {
  label: string;
  /** A token: `var(--chart-1)`. The colour belongs to the thing, not to its rank. */
  color: string;
};

export type ChartColumn = {
  id: string;
  /** Under the column. */
  label: string;
  /** In the tooltip and the table. */
  title: string;
  /** One per series, in the unit `format` shows. */
  values: readonly number[];
};

const compact = new Intl.NumberFormat("ar-u-nu-latn", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/**
 * Columns over time, the oldest at the right as Arabic reads: side by side,
 * or `stacked` when the series are parts of one whole. Names above it when
 * there are several, the figures on hover, and all of them in a table below
 * (which is also what a screen reader gets).
 */
export function ColumnsChart({
  caption,
  rowHeader,
  columns,
  series,
  stacked = false,
  format,
  toAxis = (v) => v,
  whole = false,
  emptyText,
  className,
}: {
  caption: string;
  rowHeader: string;
  /** Oldest first. */
  columns: readonly ChartColumn[];
  series: readonly ChartSeries[];
  stacked?: boolean;
  format: (value: number) => ReactNode;
  /** The value as the axis counts it (minor units to the currency's own). */
  toAxis?: (value: number) => number;
  /** Counted things: no halves on the axis. */
  whole?: boolean;
  emptyText: string;
  className?: string;
}) {
  if (columns.every((c) => c.values.every((v) => v === 0)))
    return (
      <p className="rounded-lg border border-dashed p-4 text-muted-foreground">
        {emptyText}
      </p>
    );
  // Newest first: laid out from the left, so time runs from the right.
  const data = columns
    .map((c) => ({
      column: c,
      label: c.label,
      ...Object.fromEntries(c.values.map((v, i) => [`s${i}`, toAxis(v)])),
    }))
    .reverse();
  const bars = series.map((s, i) => ({ ...s, key: `s${i}`, top: i === series.length - 1 }));
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      {series.length > 1 && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-small">
          {series.map((s) => (
            <ChartKey key={s.label} color={s.color}>
              {s.label}
            </ChartKey>
          ))}
        </div>
      )}
      <div aria-hidden className={cn("h-64 w-full", className)} dir="ltr">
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
              dataKey="label"
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
              interval="equidistantPreserveStart"
              minTickGap={8}
            />
            <YAxis
              orientation="right"
              width={56}
              allowDecimals={!whole}
              // Isolated as RTL: the chart itself is laid out left to right.
              tickFormatter={(v: number) => `\u2067${compact.format(v)}\u2069`}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={(p) => <Tip {...p} series={series} format={format} />}
            />
            {/* Side by side they are drawn from the left: the first one goes last. */}
            {(stacked ? bars : bars.toReversed()).map((b) => (
              <Bar
                key={b.key}
                dataKey={b.key}
                fill={b.color}
                maxBarSize={24}
                {...(stacked
                  ? { stackId: "all", stroke: "var(--card)", strokeWidth: 1 }
                  : {})}
                radius={!stacked || b.top ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <CollapsibleSection title="عرض الأرقام في جدول">
        <div className="overflow-x-auto">
          <table className="w-full text-small">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr className="border-b text-muted-foreground">
                <th scope="col" className="py-2 pe-3 text-start font-medium">
                  {rowHeader}
                </th>
                {series.map((s) => (
                  <th
                    key={s.label}
                    scope="col"
                    className="py-2 ps-3 text-end font-medium"
                  >
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {columns.map((c) => (
                <tr key={c.id} className="border-b last:border-0">
                  <th scope="row" className="py-2 pe-3 text-start font-normal">
                    {c.title}
                  </th>
                  {c.values.map((v, i) => (
                    <td
                      key={series[i]?.label ?? i}
                      className="tabular py-2 ps-3 text-end"
                    >
                      {format(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>
    </div>
  );
}

function Tip({
  active,
  payload,
  series,
  format,
}: Pick<TooltipContentProps, "active" | "payload"> & {
  series: readonly ChartSeries[];
  format: (value: number) => ReactNode;
}) {
  const row = payload?.[0]?.payload as { column: ChartColumn } | undefined;
  if (!active || !row) return null;
  return (
    <div
      dir="rtl"
      className="grid gap-1 rounded-lg border bg-popover p-3 text-small text-popover-foreground shadow-md"
    >
      <p className="font-semibold">{row.column.title}</p>
      {series.map((s, i) => (
        <p key={s.label} className="flex items-center justify-between gap-4">
          <ChartKey color={s.color}>{s.label}</ChartKey>
          <span className="tabular">{format(row.column.values[i] ?? 0)}</span>
        </p>
      ))}
    </div>
  );
}
