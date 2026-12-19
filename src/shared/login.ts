/**
 * Matching a typed email to an account (demo mode, DEC-031). The real sign-in
 * (password, session) comes with the API; here the password is not checked, and
 * the screen says so. Pure, so the same rule serves the service and its test.
 */

export type LoginAccount = { id: string; email: string; isActive: boolean };

export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();

export const UNKNOWN_EMAIL_MESSAGE =
  "لا يوجد حساب بهذا البريد. تحقق من كتابته، أو اختر أحد حسابات العرض أدناه.";
export const DISABLED_ACCOUNT_MESSAGE =
  "هذا الحساب معطّل. اطلب من مالك المدرسة تفعيله.";

export type LoginMatch =
  | { ok: true; id: string }
  | { ok: false; message: string };

/** The account of this email, or why there is none. Case and spaces do not matter. */
export function matchLogin(
  accounts: readonly LoginAccount[],
  email: string,
): LoginMatch {
  const wanted = normalizeEmail(email);
  const found = accounts.find((a) => normalizeEmail(a.email) === wanted);
  if (!found) return { ok: false, message: UNKNOWN_EMAIL_MESSAGE };
  if (!found.isActive) return { ok: false, message: DISABLED_ACCOUNT_MESSAGE };
  return { ok: true, id: found.id };
}

/** The demo accounts offered under the form: one per role, in this order. */
export const DEMO_ACCOUNT_ROLES = [
  { key: "owner", label: "مالك المدرسة" },
  { key: "branch_manager", label: "مدير فرع" },
  { key: "accountant", label: "محاسب" },
  { key: "finance_affairs", label: "مسؤول مالي" },
] as const;
