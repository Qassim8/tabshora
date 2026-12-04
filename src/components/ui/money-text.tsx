import { formatMoneyParts } from "@/shared/money";
import type { Money } from "@/shared/schemas";
import { cn } from "@/lib/utils";

type MoneyTextProps = {
  value: Money;
  /** Color negatives red and positives green (balances, adjustments). */
  signed?: boolean;
  className?: string;
};

/** An amount formatted for its own currency, with tabular digits. */
function MoneyText({ value, signed = false, className }: MoneyTextProps) {
  return (
    <span
      data-slot="money-text"
      className={cn(
        "tabular whitespace-nowrap",
        signed && value.amountMinor < 0 && "text-destructive",
        signed && value.amountMinor > 0 && "text-success",
        className,
      )}
    >
      {formatMoneyParts(value).map((p, i) =>
        p.type === "currency" ? <bdi key={i}>{p.value}</bdi> : p.value,
      )}
    </span>
  );
}

export { MoneyText, type MoneyTextProps };
