/**
 * Bankak transfers paid in Sudanese pounds (DEC-032). Pure rules shared by
 * the form and the mock service: the pounds, the rate (pounds for one unit
 * of the school's currency) and the equivalent that is written on the
 * family's account. The pounds exist only here and on the receipt; they are
 * never added to a total.
 */
import type { CurrencyCode, PaymentMethod } from "./schemas";
import { convert, money, normalizeDecimalInput } from "./money";

/** The pound Bankak pays in: the method's reason to exist, not a setting. */
export const BANKAK_CURRENCY: CurrencyCode = "SDG";

/** Digits after the point a rate may have (rates are typed by hand). */
export const BANKAK_RATE_MAX_FRACTION = 6;

/**
 * The operation number as stored and compared: Latin digits, no spaces or
 * dashes, upper case. The same number typed two ways is the same number.
 */
export function normalizeBankakRef(text: string): string {
  return normalizeDecimalInput(text)
    .replace(/[\u200e\u200f\u061c]/g, "")
    .replace(/[-_.]/g, "")
    .toUpperCase();
}

/** «600» or «600.5»: the rate as exact decimal text, or null when unusable. */
export function parseBankakRate(text: string): string | null {
  const t = normalizeDecimalInput(text);
  const m = /^(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return null;
  const frac = (m[2] ?? "").replace(/0+$/, "");
  if (frac.length > BANKAK_RATE_MAX_FRACTION) return null;
  const rate = frac ? `${m[1]}.${frac}` : (m[1] ?? "");
  return /^0+(\.0*)?$/.test(rate) ? null : rate;
}

/**
 * What the pounds are worth in the payment's currency, half-up like every
 * other conversion. null when the rate is not usable.
 */
export function bankakEquivalentMinor(
  poundsMinor: number,
  rate: string,
  currency: CurrencyCode,
): number | null {
  const r = parseBankakRate(rate);
  if (r === null || !Number.isInteger(poundsMinor) || poundsMinor <= 0)
    return null;
  return convert(
    money(poundsMinor, BANKAK_CURRENCY),
    { baseCurrency: currency, quoteCurrency: BANKAK_CURRENCY, rate: r },
    currency,
  ).amountMinor;
}

/**
 * A cashbox that takes bank transfers takes Bankak too (it is one of them),
 * so no cashbox has to be edited when the method appears.
 */
export function cashboxAccepts(
  methods: readonly PaymentMethod[],
  method: PaymentMethod,
): boolean {
  return (
    methods.includes(method) ||
    (method === "bankak_sdg" && methods.includes("bank_transfer"))
  );
}

/** The methods a cashbox offers, with Bankak next to the transfer. */
export function offeredMethods(
  methods: readonly PaymentMethod[],
): PaymentMethod[] {
  return methods.includes("bank_transfer") && !methods.includes("bankak_sdg")
    ? [...methods, "bankak_sdg"]
    : [...methods];
}
