/**
 * Password rules and temporary passwords (docs/server/03-auth-security.md §3).
 * Pure, shared by the server and the demo mock. Randomness comes from the
 * caller (crypto on the server), never from here.
 */

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Letters and digits without look-alikes: no 0/O, 1/l/I. */
export const TEMP_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

/**
 * 12 characters as xxxx-xxxx-xxxx. `randomInt(n)` returns an integer in
 * [0, n); a cryptographic source on the server.
 */
export function generateTemporaryPassword(randomInt: (max: number) => number): string {
  const chars = Array.from({ length: 12 }, () => {
    const c = TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)];
    if (c === undefined) throw new RangeError("random source out of range");
    return c;
  });
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8, 12)].map((p) => p.join("")).join("-");
}

export type PasswordContext = { email?: string; fullName?: string };

/**
 * Why a new password is not acceptable, in words for the user, or null.
 * Length only, no composition rules; the server adds the common-passwords list.
 */
export function passwordProblem(password: string, ctx: PasswordContext = {}): string | null {
  if (password.length < PASSWORD_MIN_LENGTH)
    return `اكتب ${PASSWORD_MIN_LENGTH} أحرف على الأقل`;
  if (password.length > PASSWORD_MAX_LENGTH) return "كلمة المرور طويلة جداً";
  const lower = password.toLowerCase();
  const email = ctx.email?.trim().toLowerCase();
  if (email && (lower === email || lower === email.split("@")[0]))
    return "لا تستعمل بريدك ككلمة مرور";
  const name = ctx.fullName?.trim().toLowerCase();
  if (name && lower === name) return "لا تستعمل اسمك ككلمة مرور";
  if (/^(.)\1+$/.test(password)) return "اختر كلمة مرور أصعب من تكرار حرف واحد";
  return null;
}
