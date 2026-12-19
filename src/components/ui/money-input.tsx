import { useState, type ComponentProps } from "react";
import {
  currencyDecimals,
  currencySymbol,
  fromMinor,
  normalizeDecimalInput,
  toMinor,
} from "@/shared/money";
import type { CurrencyCode } from "@/shared/schemas";
import { cn } from "@/lib/utils";

type MoneyInputProps = Omit<
  ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "onChange" | "inputMode"
> & {
  currency: CurrencyCode;
  /** Integer minor units, or null when empty. */
  value: number | null;
  onChange: (amountMinor: number | null) => void;
  /** Largest number of integer digits accepted. */
  maxIntegerDigits?: number;
  /** Classes for the text field itself (a large amount field). */
  inputClassName?: string;
};

/** "" -> null; otherwise exact minor units (throws on invalid text). */
const parse = (text: string, currency: CurrencyCode): number | null => {
  if (text === "" || text === ".") return null;
  const plain = text.startsWith(".") ? `0${text}` : text.replace(/\.$/, "");
  return toMinor(plain, currency);
};

const format = (value: number | null, currency: CurrencyCode): string =>
  value === null ? "" : fromMinor(value, currency);

const sameAs = (text: string, value: number | null, currency: CurrencyCode) => {
  try {
    return parse(text, currency) === value;
  } catch {
    return false;
  }
};

/**
 * Amount entry in major units (what people type), stored as integer minor
 * units (what the system keeps). Never goes through a float: the text is
 * parsed exactly by toMinor. Keystrokes that would exceed the currency's
 * decimals are rejected; the currency symbol is always shown.
 */
function MoneyInput({
  currency,
  value,
  onChange,
  maxIntegerDigits = 12,
  className,
  inputClassName,
  id,
  onBlur,
  "aria-describedby": describedBy,
  ...props
}: MoneyInputProps) {
  const decimals = currencyDecimals(currency);
  const [text, setText] = useState(() => format(value, currency));
  const [prev, setPrev] = useState({ value, currency });

  // Adopt changes from outside (form reset, currency switch) during render.
  if (prev.value !== value || prev.currency !== currency) {
    setPrev({ value, currency });
    if (!sameAs(text, value, currency)) setText(format(value, currency));
  }

  const pattern = new RegExp(
    decimals > 0
      ? `^\\d{0,${maxIntegerDigits}}(\\.\\d{0,${decimals}})?$`
      : `^\\d{0,${maxIntegerDigits}}$`,
  );

  const handleChange = (raw: string) => {
    const next = normalizeDecimalInput(raw);
    if (!pattern.test(next)) return; // reject: extra decimals, letters, sign
    let minor: number | null;
    try {
      minor = parse(next, currency);
    } catch {
      return;
    }
    setText(next);
    if (minor !== value) onChange(minor);
  };

  const symbolId = id ? `${id}-currency` : undefined;
  const symbol = currencySymbol(currency);

  return (
    <div
      data-slot="money-input"
      className={cn(
        "flex h-9 w-full min-w-0 items-stretch overflow-hidden rounded-md border border-input bg-card shadow-xs transition-[color,box-shadow]",
        "focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50",
        "has-[input[aria-invalid=true]]:border-destructive has-[input[aria-invalid=true]]:ring-destructive/20",
        "has-[input:disabled]:cursor-not-allowed has-[input:disabled]:opacity-50",
        className,
      )}
    >
      <input
        id={id}
        type="text"
        inputMode={decimals > 0 ? "decimal" : "numeric"}
        autoComplete="off"
        dir="ltr"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={(e) => {
          // Show the canonical form ("12.5" -> "12.50") once editing ends.
          setText(format(value, currency));
          onBlur?.(e);
        }}
        aria-describedby={
          [describedBy, symbolId].filter(Boolean).join(" ") || undefined
        }
        className={cn(
          "tabular min-w-0 flex-1 bg-transparent px-3 text-end text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed md:text-sm",
          inputClassName,
        )}
        {...props}
      />
      <span
        id={symbolId}
        title={currency}
        className="flex shrink-0 items-center border-s border-input bg-muted px-3 text-small text-muted-foreground select-none"
      >
        <bdi>{symbol}</bdi>
      </span>
    </div>
  );
}

export { MoneyInput, type MoneyInputProps };
