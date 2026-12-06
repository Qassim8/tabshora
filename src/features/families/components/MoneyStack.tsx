import { MoneyText } from "@/components/ui/money-text";
import { money } from "@/shared/money";
import type { CurrencyCode } from "@/shared/schemas";

/** One amount per currency, stacked (never summed across currencies). */
export function MoneyStack({
  rows,
  className,
  danger = false,
}: {
  rows: readonly { currency: CurrencyCode; amountMinor: number }[];
  className?: string;
  /** Red when above zero (overdue). */
  danger?: boolean;
}) {
  if (rows.length === 0)
    return <span className="text-muted-foreground">—</span>;
  return (
    <span className={className ?? "grid justify-items-end"}>
      {rows.map((r) => (
        <MoneyText
          key={r.currency}
          value={money(r.amountMinor, r.currency)}
          className={
            danger && r.amountMinor > 0 ? "text-destructive" : undefined
          }
        />
      ))}
    </span>
  );
}
