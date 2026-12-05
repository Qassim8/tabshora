import type { CountryCode } from "./schemas";

/**
 * Countries offered for nationality, Arab states first (the school's usual
 * families), then common others. Names come from the browser's Arabic locale
 * data, so no hand-typed spelling to keep in step with ISO.
 */
const CODES = [
  "SA", "SD", "EG", "YE", "SY", "JO", "PS", "LB", "IQ", "KW", "BH", "QA",
  "AE", "OM", "LY", "TN", "DZ", "MA", "MR", "SO", "DJ", "KM", "ER", "TD",
  "PK", "IN", "BD", "AF", "IR", "TR", "ID", "PH", "ET", "NG", "SN", "ML",
  "NE", "US", "GB", "CA", "DE", "FR",
] as const;

let names: Intl.DisplayNames | null = null;
const displayNames = (): Intl.DisplayNames | null => {
  try {
    names ??= new Intl.DisplayNames(["ar"], { type: "region" });
    return names;
  } catch {
    return null;
  }
};

/** Arabic name of a country code (falls back to the code itself). */
export const countryName = (code: string): string =>
  displayNames()?.of(code) ?? code;

export const COUNTRY_OPTIONS: readonly { value: CountryCode; label: string }[] =
  CODES.map((code) => ({ value: code, label: countryName(code) }));
