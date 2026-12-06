import { countryName } from "./countries";

/**
 * Time zones a school is likely to use (Arab states first). The stored value
 * is the IANA name; "today" in every date rule comes from it (DEC-011).
 */
export const TIMEZONE_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "Asia/Riyadh", label: "الرياض (السعودية، الكويت، العراق)" },
  { value: "Asia/Dubai", label: "دبي (الإمارات وعُمان)" },
  { value: "Asia/Qatar", label: "الدوحة (قطر)" },
  { value: "Asia/Bahrain", label: "المنامة (البحرين)" },
  { value: "Asia/Aden", label: "عدن (اليمن)" },
  { value: "Asia/Amman", label: "عمّان (الأردن)" },
  { value: "Asia/Damascus", label: "دمشق (سوريا)" },
  { value: "Asia/Beirut", label: "بيروت (لبنان)" },
  { value: "Africa/Cairo", label: "القاهرة (مصر)" },
  { value: "Africa/Khartoum", label: "الخرطوم (السودان)" },
  { value: "Africa/Tripoli", label: "طرابلس (ليبيا)" },
  { value: "Africa/Tunis", label: "تونس" },
  { value: "Africa/Algiers", label: "الجزائر" },
  { value: "Africa/Casablanca", label: "الدار البيضاء (المغرب)" },
  { value: "Europe/Istanbul", label: "إسطنبول (تركيا)" },
];

/** Country calling codes (no "+") offered for local phone numbers. */
const CALLING: readonly [string, string][] = [
  ["SA", "966"],
  ["AE", "971"],
  ["KW", "965"],
  ["QA", "974"],
  ["BH", "973"],
  ["OM", "968"],
  ["YE", "967"],
  ["JO", "962"],
  ["SY", "963"],
  ["LB", "961"],
  ["IQ", "964"],
  ["PS", "970"],
  ["EG", "20"],
  ["SD", "249"],
  ["LY", "218"],
  ["TN", "216"],
  ["DZ", "213"],
  ["MA", "212"],
  ["TR", "90"],
];

export const CALLING_CODE_OPTIONS: readonly { value: string; label: string }[] =
  CALLING.map(([country, dial]) => ({
    value: dial,
    label: `${countryName(country)} (+${dial})`,
  }));

/** "Asia/Riyadh" → "الرياض (…)" (the IANA name when it is not in the list). */
export const timezoneLabel = (zone: string): string =>
  TIMEZONE_OPTIONS.find((o) => o.value === zone)?.label ?? zone;

/** "966" → "السعودية (+966)". */
export const callingCodeLabel = (code: string): string =>
  CALLING_CODE_OPTIONS.find((o) => o.value === code)?.label ?? `+${code}`;
