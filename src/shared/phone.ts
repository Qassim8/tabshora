/**
 * Phone numbers are stored in E.164 (`+966501234567`) so duplicate checks and
 * search never depend on how the number was typed. The country code to assume
 * for local numbers comes from the school settings (a branch may override).
 */

/** Matches the country code a branch/school stores: digits only, no "+". */
export const COUNTRY_CODE_PATTERN = /^[1-9]\d{0,2}$/;
export const DEFAULT_COUNTRY_CODE = "966";

const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII. */
export function toWesternDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export const isE164 = (value: string): boolean => E164_PATTERN.test(value);

/**
 * Typed number → E.164, or null when it cannot be one.
 *  - `+…` and `00…` are international and kept as typed (any country).
 *  - A leading local `0` is replaced by the country code.
 *  - Spaces, dashes, dots and brackets are ignored; Arabic digits accepted.
 */
export function normalizePhone(
  raw: string,
  defaultCountryCode: string = DEFAULT_COUNTRY_CODE,
): string | null {
  const cleaned = toWesternDigits(raw).replace(
    /[\s\-.()[\]\u200e\u200f\u202a-\u202e]/g,
    "",
  );
  if (cleaned === "" || /[^\d+]/.test(cleaned) || cleaned.lastIndexOf("+") > 0)
    return null;

  let digits: string;
  if (cleaned.startsWith("+")) {
    digits = cleaned.slice(1);
    // "+966 (0) 50…": a trunk zero typed after the default country code.
    if (digits.startsWith(`${defaultCountryCode}0`))
      digits = defaultCountryCode + digits.slice(defaultCountryCode.length + 1);
  } else if (cleaned.startsWith("00")) {
    digits = cleaned.slice(2);
  } else if (cleaned.startsWith("0")) {
    digits = defaultCountryCode + cleaned.slice(1);
  } else if (
    cleaned.startsWith(defaultCountryCode) &&
    cleaned.length >= defaultCountryCode.length + 8
  ) {
    digits = cleaned; // 966501234567: already carries the code
  } else {
    digits = defaultCountryCode + cleaned; // 501234567
  }

  const e164 = `+${digits}`;
  return isE164(e164) ? e164 : null;
}

export const samePhone = (a: string, b: string, cc?: string): boolean => {
  const na = normalizePhone(a, cc);
  return na !== null && na === normalizePhone(b, cc);
};

/** Digits of what someone typed in a search box, without a leading 0/00/+. */
export function phoneSearchDigits(query: string): string {
  const digits = toWesternDigits(query).replace(/\D/g, "");
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0")) return digits.slice(1);
  return digits;
}

/** True when a stored E.164 number contains what was typed (min 3 digits). */
export function phoneMatchesQuery(stored: string, query: string): boolean {
  const q = phoneSearchDigits(query);
  return q.length >= 3 && stored.replace(/\D/g, "").includes(q);
}

/** Looks like a phone search rather than a name (mostly digits). */
export const looksLikePhone = (query: string): boolean =>
  /^[\s+\-()\d٠-٩۰-۹]{3,}$/.test(query.trim());

const KNOWN_COUNTRY_CODES = [
  "966",
  "971",
  "974",
  "973",
  "968",
  "965",
  "962",
  "961",
  "963",
  "964",
  "967",
  "970",
  "249",
  "218",
  "212",
  "213",
  "216",
  "20",
  "90",
  "44",
  "1",
];

/**
 * Readable form for display: `+966 50 123 4567`. Always render inside an
 * element with `dir="ltr"` (see <PhoneText>), or the + jumps in RTL text.
 */
export function formatPhoneDisplay(e164: string): string {
  if (!isE164(e164)) return e164;
  const digits = e164.slice(1);
  const code =
    KNOWN_COUNTRY_CODES.find((c) => digits.startsWith(c)) ?? digits.slice(0, 3);
  const rest = digits.slice(code.length);
  const grouped =
    rest.length === 9
      ? `${rest.slice(0, 2)} ${rest.slice(2, 5)} ${rest.slice(5)}`
      : (rest.match(/.{1,3}/g) ?? []).join(" ");
  return `+${code} ${grouped}`;
}

/** `+966501234567` → `0501234567` (the way it is typed on local forms). */
export function toLocalPhone(e164: string): string {
  if (!isE164(e164)) return e164;
  const digits = e164.slice(1);
  const code =
    KNOWN_COUNTRY_CODES.find((c) => digits.startsWith(c)) ?? digits.slice(0, 3);
  return `0${digits.slice(code.length)}`;
}

/**
 * A wa.me link for a stored E.164 number (the WhatsApp reminder channel of
 * the first release); null when the number is not E.164.
 */
export function whatsappUrl(e164: string, text?: string): string | null {
  if (!isE164(e164)) return null;
  const base = `https://wa.me/${e164.slice(1)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
