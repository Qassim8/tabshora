/** Arabic-aware search normalization: hamza/alef forms, ta marbuta, ya, diacritics. */
export function normalizeArabic(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/[ً-ْـ]/g, "") // tashkeel + tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export const matchesSearch = (
  query: string,
  ...fields: (string | null | undefined)[]
) => {
  const q = normalizeArabic(query);
  if (!q) return true;
  return fields.some((f) => f != null && normalizeArabic(f).includes(q));
};

/**
 * Name search: every word of the query must appear in some field, in any
 * order, so "محمد الحربي" finds "محمد عبدالله سعد الحربي".
 */
export const matchesNameSearch = (
  query: string,
  ...fields: (string | null | undefined)[]
) => {
  const words = normalizeArabic(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fields
    .filter((f): f is string => f != null)
    .map(normalizeArabic)
    .join(" ");
  return words.every((w) => haystack.includes(w));
};
