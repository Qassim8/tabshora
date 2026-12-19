/** A receipt field worth printing: trimmed, or null when empty. */
export const receiptText = (v: string | null) =>
  v && v.trim() !== "" ? v.trim() : null;
