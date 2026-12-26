import { toWesternDigits } from "./phone";

/**
 * «رقم ولي الأمر» (DEC-053): the number the school gives a paying guardian,
 * so the right one is found when two share a full name. One sequence for the
 * whole school, given with the family account and never changed or reused.
 */
export const PAYER_NUMBER_LABEL = "رقم ولي الأمر";

export const formatPayerNumber = (n: number) =>
  `P-${String(n).padStart(5, "0")}`;

/**
 * What was typed in a search box as a payer's number, or null when it cannot
 * be one: «125», «٠٠١٢٥», «p-125» and «P00125» are all `P-00125`. Bare digits
 * with a leading zero count only when written in full, so the start of a phone
 * («0501») is not taken for a number.
 */
export function payerNumberOf(query: string): string | null {
  const m = /^(p\s*-?\s*)?(\d{1,7})$/i.exec(toWesternDigits(query).trim());
  if (!m?.[2]) return null;
  const n = Number(m[2]);
  if (n === 0) return null;
  if (!m[1] && m[2].startsWith("0") && m[2].length < 5) return null;
  return formatPayerNumber(n);
}

export const isPayerNumberSearch = (
  query: string,
  payerNumber: string | null | undefined,
): boolean => payerNumber != null && payerNumberOf(query) === payerNumber;

/** Two letters are enough to search a name; a payer's number may be one digit. */
export const isSearchable = (query: string): boolean =>
  query.trim().length >= 2 || payerNumberOf(query) !== null;
