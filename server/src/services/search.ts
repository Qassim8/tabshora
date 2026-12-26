/** Search conditions shared by the lists: names folded like the browser folds them, phones by their digits. */
import { sql, type Expression, type SqlBool } from "kysely";
import { looksLikePhone, phoneSearchDigits } from "@/shared/phone";
import { payerNumberOf } from "@/shared/payerNumber";
import { normalizeArabic } from "@/shared/text";

/** Every word of the query inside the (folded) text, in any order. */
export const wordsIn = (query: string, haystack: Expression<string | null>): Expression<SqlBool> => {
  const words = normalizeArabic(query).split(" ").filter(Boolean);
  if (words.length === 0) return sql<SqlBool>`true`;
  return sql<SqlBool>`(${sql.join(
    words.map((w) => sql<SqlBool>`position(${w} in arabic_norm(coalesce(${haystack}, ''))) > 0`),
    sql` and `,
  )})`;
};

/** The number of a paying guardian as typed («125», «P-00125»): that payer only (DEC-053). */
export const payerNumberIs = (query: string, column: string): Expression<SqlBool> => {
  const number = payerNumberOf(query);
  return number === null ? sql<SqlBool>`false` : sql<SqlBool>`(${sql.ref(column)} = ${number})`;
};

/** The same for a guardian, through the account they pay on. */
export const guardianHasPayerNumber = (query: string, guardianId: string): Expression<SqlBool> =>
  payerNumberOf(query) === null
    ? sql<SqlBool>`false`
    : sql<SqlBool>`exists (select 1 from family_accounts pn where pn.guardian_id = ${sql.ref(guardianId)} and ${payerNumberIs(query, "pn.payer_number")})`;

/** A phone search ("0501…") matches a stored E.164 number that holds the digits. */
export const phoneHas = (query: string, column: string): Expression<SqlBool> => {
  const digits = phoneSearchDigits(query);
  if (!looksLikePhone(query) || digits.length < 3) return sql<SqlBool>`false`;
  return sql<SqlBool>`position(${digits} in regexp_replace(${sql.ref(column)}, '\\D', '', 'g')) > 0`;
};
