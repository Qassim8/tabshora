/**
 * A person's name in parts. `fullName` is always derived from them, never
 * typed (in PostgreSQL it will be a generated column: see DEC-016).
 */
export type NameParts = {
  firstName: string;
  fatherName: string;
  /** Optional: not every school or platform asks for it. */
  grandfatherName: string | null;
  familyName: string;
};

/** First, father, grandfather (when present), family; single-spaced. */
export function deriveFullName(parts: NameParts): string {
  return [
    parts.firstName,
    parts.fatherName,
    parts.grandfatherName,
    parts.familyName,
  ]
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

/** Words that join with the next one to form a single name (عبد الله). */
const JOINING = new Set(["عبد", "ابو", "أبو", "ابن", "بن", "آل", "ال"]);

/**
 * The first name of a guardian, for display only (the public receipt page):
 * the first word, or the first two when it is a joining word (عبد الله).
 * The full name is never split into stored parts (DEC-038).
 */
export function firstNameOf(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const [first = "", second] = words;
  return JOINING.has(first) && second !== undefined
    ? `${first} ${second}`
    : first;
}

/**
 * A reasonable split of a free-text full name, for migrating existing data:
 * 1 word → first; 2 → first + family; 3 → first, father, family;
 * 4 or more → first, father, grandfather (the middle words), family.
 * Compound names such as "عبد الله" stay in one part. People should confirm
 * the result when it matters; the form shows the parts for editing.
 */
export function splitFullName(fullName: string): NameParts {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? "";
    const next = words[i + 1];
    if (JOINING.has(word) && next !== undefined && words.length > 2) {
      tokens.push(`${word} ${next}`);
      i++;
    } else {
      tokens.push(word);
    }
  }
  const [first = "", ...rest] = tokens;
  if (rest.length === 0)
    return {
      firstName: first,
      fatherName: "",
      grandfatherName: null,
      familyName: "",
    };
  const family = rest[rest.length - 1] ?? "";
  const middle = rest.slice(0, -1);
  if (middle.length === 0)
    return {
      firstName: first,
      fatherName: "",
      grandfatherName: null,
      familyName: family,
    };
  const [father = "", ...grand] = middle;
  return {
    firstName: first,
    fatherName: father,
    grandfatherName: grand.length > 0 ? grand.join(" ") : null,
    familyName: family,
  };
}
