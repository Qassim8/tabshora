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
