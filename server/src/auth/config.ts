/** Auth constants, one place (docs/server/03-auth-security.md). */
export const ACCESS_TTL_S = 10 * 60;
export const REFRESH_TTL_MS = 14 * 24 * 3600_000;
export const FAMILY_LIMIT_MS = 60 * 24 * 3600_000;
export const REFRESH_GRACE_MS = 10_000;

export const MAX_FAILED_LOGINS = 5;
export const LOCK_BASE_MIN = 15;
export const LOCK_MAX_MIN = 24 * 60;

export const COOKIE = {
  access: "tb_access",
  refresh: "tb_refresh",
  csrf: "tb_csrf",
} as const;
export const CSRF_HEADER = "x-csrf-token";

export const ARGON2 = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

/** What the user reads after a failed sign-in: never says whether the email exists. */
export const BAD_CREDENTIALS_MESSAGE = "البريد أو كلمة المرور غير صحيحة";
