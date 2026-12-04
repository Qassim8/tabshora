import type { Currency, CurrencyCode, Money } from "./schemas";

export class CurrencyMismatchError extends Error {
  constructor(a: CurrencyCode, b: CurrencyCode) {
    super(`لا يمكن جمع أو طرح عملتين مختلفتين: ${a} و ${b}`);
    this.name = "CurrencyMismatchError";
  }
}

/* ---------- currency catalog ---------- */

const catalog = new Map<
  CurrencyCode,
  Pick<Currency, "code" | "decimals" | "symbol">
>();

/** Loaded from school settings at startup; never hard-coded per currency. */
export function registerCurrencies(currencies: readonly Currency[]): void {
  for (const c of currencies) catalog.set(c.code, c);
}

/** Decimals from the catalog, falling back to ISO 4217 via Intl. */
export function currencyDecimals(code: CurrencyCode): number {
  const known = catalog.get(code);
  if (known) return known.decimals;
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: code,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

/** Display symbol: the catalog's, otherwise Intl's narrow symbol, else the code. */
export function currencySymbol(
  code: CurrencyCode,
  locale = "ar-u-nu-latn",
): string {
  const known = catalog.get(code);
  if (known) return known.symbol;
  const part = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    currencyDisplay: "narrowSymbol",
  })
    .formatToParts(0)
    .find((p) => p.type === "currency");
  return part?.value ?? code;
}

/**
 * Keyboard input -> plain decimal text: Arabic-Indic/Persian digits become
 * Latin, "٫" becomes ".", grouping separators and spaces are dropped.
 */
export function normalizeDecimalInput(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/[,٬\s]/g, "");
}

/* ---------- conversions between major/minor ---------- */

const DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

/**
 * "1234.5" (major units) -> 123450 (minor units). Strings are parsed
 * exactly; extra fraction digits are rejected rather than rounded.
 */
export function toMinor(
  amount: string | number,
  currency: CurrencyCode,
): number {
  const decimals = currencyDecimals(currency);
  const text =
    typeof amount === "number" ? numberToPlain(amount) : amount.trim();
  const m = DECIMAL.exec(text);
  if (!m) throw new Error(`مبلغ غير صالح: ${text}`);
  const [, sign, int = "0", frac = ""] = m;
  if (frac.replace(/0+$/, "").length > decimals) {
    throw new Error(
      `المبلغ ${text} يتجاوز ${decimals} منازل عشرية للعملة ${currency}`,
    );
  }
  const minor = BigInt(int + frac.padEnd(decimals, "0").slice(0, decimals));
  return toSafeNumber(sign ? -minor : minor);
}

/** 123450 -> "1234.50" (exact decimal string, no float math). */
export function fromMinor(amountMinor: number, currency: CurrencyCode): string {
  assertInt(amountMinor);
  const decimals = currencyDecimals(currency);
  const neg = amountMinor < 0;
  const digits = String(Math.abs(amountMinor)).padStart(decimals + 1, "0");
  const int = digits.slice(0, digits.length - decimals);
  const frac = digits.slice(digits.length - decimals);
  return `${neg ? "-" : ""}${int}${decimals > 0 ? `.${frac}` : ""}`;
}

export const money = (amountMinor: number, currency: CurrencyCode): Money => {
  assertInt(amountMinor);
  return { amountMinor, currency };
};

export const zero = (currency: CurrencyCode): Money => money(0, currency);

/* ---------- arithmetic (same currency only) ---------- */

export function add(a: Money, b: Money): Money {
  if (a.currency !== b.currency)
    throw new CurrencyMismatchError(a.currency, b.currency);
  return money(
    toSafeNumber(BigInt(a.amountMinor) + BigInt(b.amountMinor)),
    a.currency,
  );
}

export function sub(a: Money, b: Money): Money {
  if (a.currency !== b.currency)
    throw new CurrencyMismatchError(a.currency, b.currency);
  return money(
    toSafeNumber(BigInt(a.amountMinor) - BigInt(b.amountMinor)),
    a.currency,
  );
}

export function sum(items: readonly Money[], currency: CurrencyCode): Money {
  return items.reduce<Money>((acc, m) => add(acc, m), zero(currency));
}

/* ---------- conversion ---------- */

export type RateLike = {
  baseCurrency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  /** Decimal string: 1 base = rate quote. */
  rate: string;
};

/**
 * Convert using `1 base = rate quote`, in either direction.
 * Rounds half away from zero ("half-up" on the magnitude) to the
 * target currency's decimals. Rounding rule is provisional (see doc §20).
 */
export function convert(m: Money, rate: RateLike, target: CurrencyCode): Money {
  if (m.currency === target) return m;
  const { num, den } = parseRate(rate.rate);
  if (num === 0n) throw new Error("سعر التحويل لا يكون صفراً");
  const srcScale = 10n ** BigInt(currencyDecimals(m.currency));
  const dstScale = 10n ** BigInt(currencyDecimals(target));
  const amount = BigInt(m.amountMinor);

  let n: bigint;
  let d: bigint;
  if (m.currency === rate.baseCurrency && target === rate.quoteCurrency) {
    n = amount * num * dstScale;
    d = den * srcScale;
  } else if (
    m.currency === rate.quoteCurrency &&
    target === rate.baseCurrency
  ) {
    n = amount * den * dstScale;
    d = num * srcScale;
  } else {
    throw new Error(
      `السعر ${rate.baseCurrency}/${rate.quoteCurrency} لا يصلح للتحويل من ${m.currency} إلى ${target}`,
    );
  }
  return money(toSafeNumber(divRoundHalfAwayFromZero(n, d)), target);
}

/* ---------- formatting ---------- */

const moneyFormat = (currency: CurrencyCode, locale: string) => {
  const decimals = currencyDecimals(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

/** Arabic text with Latin digits; decimals come from the currency catalog. */
export function formatMoney(m: Money, locale = "ar-u-nu-latn"): string {
  // Intl accepts exact decimal strings; avoids float error on large values.
  return moneyFormat(m.currency, locale).format(
    fromMinor(m.amountMinor, m.currency) as `${number}`,
  );
}

/**
 * The same text as formatMoney, split into parts, so the UI can isolate the
 * currency symbol ("US$" would otherwise reorder inside Arabic text).
 */
export function formatMoneyParts(
  m: Money,
  locale = "ar-u-nu-latn",
): Intl.NumberFormatPart[] {
  return moneyFormat(m.currency, locale).formatToParts(
    fromMinor(m.amountMinor, m.currency) as `${number}`,
  );
}

/* ---------- helpers ---------- */

function parseRate(rate: string): { num: bigint; den: bigint } {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(rate.trim());
  if (!m) throw new Error(`سعر تحويل غير صالح: ${rate}`);
  const [, int = "0", frac = ""] = m;
  return { num: BigInt(int + frac), den: 10n ** BigInt(frac.length) };
}

function divRoundHalfAwayFromZero(n: bigint, d: bigint): bigint {
  const neg = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n;
  const ad = d < 0n ? -d : d;
  const q = (an * 2n + ad) / (ad * 2n);
  return neg ? -q : q;
}

function toSafeNumber(v: bigint): number {
  if (
    v > BigInt(Number.MAX_SAFE_INTEGER) ||
    v < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new RangeError("المبلغ خارج النطاق الآمن");
  }
  return Number(v);
}

function assertInt(n: number): void {
  if (!Number.isSafeInteger(n))
    throw new RangeError(`المبلغ يجب أن يكون عدداً صحيحاً: ${n}`);
}

function numberToPlain(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`مبلغ غير صالح: ${n}`);
  // Up to 4 decimals covers every ISO currency; trims float noise like 0.1+0.2.
  return n.toFixed(4).replace(/\.?0+$/, "");
}
