import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChartKey } from "./ChartKey";

export type BarListRow = {
  id: string;
  label: string;
  /** Where the row leads (a list, a file). */
  to?: string;
  /** What is written at the end of the row. */
  value: ReactNode;
  /** Beside the value, quieter: a share, a unit. */
  note?: ReactNode;
  /** One per part, in the order of `parts`; the longest row fills the width. */
  amounts: readonly number[];
};

/**
 * Things compared with one another, the length of the bar being the amount:
 * a name, its figure and a thin bar, split when it has parts. The figures are
 * written, so the bars are for the eye alone.
 */
export function BarList({
  rows,
  parts,
  max,
}: {
  rows: readonly BarListRow[];
  /** One colour, or a name and a colour per part. */
  parts: readonly { label?: string; color: string }[];
  /** What fills the width (default: the largest row). */
  max?: number;
}) {
  const sum = (r: BarListRow) =>
    r.amounts.reduce((s, n) => s + Math.max(0, n), 0);
  const full = max ?? Math.max(1, ...rows.map(sum));
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {parts.length > 1 && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-small">
          {parts.map((p) => (
            <ChartKey key={p.color} color={p.color}>
              {p.label ?? ""}
            </ChartKey>
          ))}
        </div>
      )}
      <ul className="grid gap-4">
        {rows.map((r) => (
          <li key={r.id} className="grid gap-1.5">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              {r.to ? (
                <Link
                  to={r.to}
                  className="rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:inline-flex max-md:min-h-11 max-md:items-center"
                >
                  {r.label}
                </Link>
              ) : (
                <span className="font-medium">{r.label}</span>
              )}
              <span className="flex items-baseline gap-2">
                <span className="tabular font-semibold">{r.value}</span>
                {r.note && (
                  <span className="tabular text-small text-muted-foreground">
                    {r.note}
                  </span>
                )}
              </span>
            </span>
            <span
              aria-hidden
              className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted"
            >
              {r.amounts.map(
                (n, i) =>
                  n > 0 && (
                    <span
                      key={parts[i]?.color ?? i}
                      className="block h-full first:rounded-s-full last:rounded-e-full"
                      style={{
                        width: `${Math.min(100, (n * 100) / full)}%`,
                        background: parts[i]?.color,
                      }}
                    />
                  ),
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
