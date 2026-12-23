/**
 * Sign-in, refresh rotation, logout and password changes
 * (docs/server/03-auth-security.md). Everything is a function of
 * (db, clock, secret): tests drive the clock instead of waiting.
 */
import crypto from "node:crypto";
import { sql } from "kysely";
import { AppError } from "@/shared/errors";
import { DISABLED_ACCOUNT_MESSAGE } from "@/shared/login";
import { generateTemporaryPassword, passwordProblem } from "@/shared/password";
import type { Db, Tx } from "../db";
import {
  BAD_CREDENTIALS_MESSAGE,
  FAMILY_LIMIT_MS,
  LOCK_BASE_MIN,
  LOCK_MAX_MIN,
  MAX_FAILED_LOGINS,
  REFRESH_GRACE_MS,
  REFRESH_TTL_MS,
} from "./config";
import { isCommonPassword } from "./commonPasswords";
import { dummyHash, hashPassword, needsRehash, verifyPassword } from "./passwordHash";
import { emailHash, hashToken, randomToken, signAccess, verifyAccess } from "./tokens";

export type AuthDeps = { db: Db; clock: () => Date; jwtSecret: string };
export type Meta = { ip: string | null; userAgent: string | null };
export type Issued = { access: string; refresh: string; csrf: string };
export type AuthState = {
  userId: string;
  sessionId: string;
  /** The account still has a temporary password: only changing it is open. */
  mustChangePassword: boolean;
};

type EventKind =
  | "login_ok"
  | "login_failed"
  | "locked"
  | "unlock"
  | "logout"
  | "refresh_reuse"
  | "password_changed"
  | "password_reset_by_owner";

const plus = (d: Date, ms: number) => new Date(d.getTime() + ms);
const cut = (s: string | null, n: number) => (s ? s.slice(0, n) : null);

async function recordEvent(
  db: Db | Tx,
  at: Date,
  e: {
    kind: EventKind;
    meta: Meta;
    userId?: string | null;
    actorId?: string | null;
    email?: string;
  },
): Promise<void> {
  await db
    .insertInto("authEvents")
    .values({
      kind: e.kind,
      userId: e.userId ?? null,
      actorId: e.actorId ?? null,
      emailHash: e.email ? emailHash(e.email) : null,
      ip: e.meta.ip,
      userAgent: cut(e.meta.userAgent, 300),
      at,
    })
    .execute();
}

const badCredentials = () => new AppError("unauthenticated", BAD_CREDENTIALS_MESSAGE);
const lockedError = (minutes: number) =>
  new AppError(
    "unauthenticated",
    `الحساب مقفل مؤقتاً؛ جرّب بعد ${minutes} دقيقة أو اطلب من المالك فتحه`,
  );

/** 15, 30, 60 … minutes, at most 24 hours: doubles per lock in the last day. */
async function lockMinutes(db: Db | Tx, userId: string, now: Date): Promise<number> {
  const since = plus(now, -24 * 3600_000);
  const r = await db
    .selectFrom("authEvents")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where("userId", "=", userId)
    .where("kind", "=", "locked")
    .where("at", ">", since)
    .executeTakeFirstOrThrow();
  return Math.min(LOCK_BASE_MIN * 2 ** Number(r.n), LOCK_MAX_MIN);
}

/** Starts a session row (new family unless `family` is given) and its tokens. */
async function openSession(
  tx: Tx,
  deps: AuthDeps,
  user: { id: string; mustChangePassword: boolean },
  now: Date,
  meta: Meta,
  csrf: string | null,
  family?: { id: string; startedAt: Date },
): Promise<{ issued: Issued; sessionId: string }> {
  const refresh = randomToken();
  const id = crypto.randomUUID();
  const familyId = family?.id ?? crypto.randomUUID();
  const startedAt = family?.startedAt ?? now;
  const expiresAt = new Date(
    Math.min(plus(now, REFRESH_TTL_MS).getTime(), plus(startedAt, FAMILY_LIMIT_MS).getTime()),
  );
  await tx
    .insertInto("sessions")
    .values({
      id,
      userId: user.id,
      familyId,
      familyStartedAt: startedAt,
      refreshTokenHash: hashToken(refresh),
      userAgent: cut(meta.userAgent, 300),
      ip: meta.ip,
      createdAt: now,
      lastUsedAt: now,
      expiresAt,
    })
    .execute();
  const access = signAccess(
    deps.jwtSecret,
    { sub: user.id, sid: id, pwd: user.mustChangePassword },
    now,
  );
  return { issued: { access, refresh, csrf: csrf ?? randomToken() }, sessionId: id };
}

export async function revokeUserSessions(
  db: Db | Tx,
  userId: string,
  reason: string,
  now: Date,
  exceptSessionId?: string,
): Promise<void> {
  let q = db
    .updateTable("sessions")
    .set({ revokedAt: sql`coalesce(revoked_at, ${now})`, revokeReason: reason })
    .where("userId", "=", userId);
  if (exceptSessionId) q = q.where("id", "<>", exceptSessionId);
  await q.execute();
}

async function revokeFamily(tx: Tx, familyId: string, reason: string, now: Date) {
  await tx
    .updateTable("sessions")
    .set({ revokedAt: sql`coalesce(revoked_at, ${now})`, revokeReason: reason })
    .where("familyId", "=", familyId)
    .execute();
}

/* ---------------------------------------------------------------- sign-in */

export async function login(
  deps: AuthDeps,
  input: { email: string; password: string },
  meta: Meta,
): Promise<{ userId: string; mustChangePassword: boolean; issued: Issued }> {
  const { db } = deps;
  const now = deps.clock();
  const email = input.email.trim();
  const user = await db
    .selectFrom("users")
    .selectAll()
    .where("email", "=", email)
    .executeTakeFirst();

  if (!user || !user.passwordHash) {
    // Same work and same answer as a wrong password.
    await verifyPassword(await dummyHash(), input.password);
    await recordEvent(db, now, { kind: "login_failed", meta, email });
    throw badCredentials();
  }

  if (user.lockedUntil && user.lockedUntil > now) {
    await recordEvent(db, now, { kind: "login_failed", meta, userId: user.id });
    throw lockedError(Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000));
  }

  if (!(await verifyPassword(user.passwordHash, input.password))) {
    await registerFailure(db, user.id, now, meta);
    throw badCredentials();
  }

  // The disabled state is revealed only to someone who knows the password.
  if (!user.isActive) {
    await recordEvent(db, now, { kind: "login_failed", meta, userId: user.id });
    throw new AppError("unauthenticated", DISABLED_ACCOUNT_MESSAGE);
  }

  const rehash = needsRehash(user.passwordHash) ? await hashPassword(input.password) : null;
  const result = await db.transaction().execute(async (tx) => {
    // The row is taken before the session is made, and read again: an account
    // disabled or given a new password since it was checked must not come out
    // of this with a live session (03-auth-security §1).
    const still = await tx
      .selectFrom("users")
      .select(["isActive", "passwordChangedAt"])
      .where("id", "=", user.id)
      .forNoKeyUpdate()
      .executeTakeFirstOrThrow();
    if (!still.isActive) throw new AppError("unauthenticated", DISABLED_ACCOUNT_MESSAGE);
    if (still.passwordChangedAt?.getTime() !== user.passwordChangedAt?.getTime()) throw badCredentials();
    await tx
      .updateTable("users")
      .set({
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: now,
        ...(rehash ? { passwordHash: rehash } : {}),
      })
      .where("id", "=", user.id)
      .execute();
    const s = await openSession(tx, deps, { id: user.id, mustChangePassword: user.mustChangePassword }, now, meta, null);
    await recordEvent(tx, now, { kind: "login_ok", meta, userId: user.id });
    return s;
  });
  return {
    userId: user.id,
    mustChangePassword: user.mustChangePassword,
    issued: result.issued,
  };
}

/** A wrong password: count it, and lock the account at the fifth in a row. */
async function registerFailure(db: Db, userId: string, now: Date, meta: Meta): Promise<void> {
  const row = await db
    .updateTable("users")
    .set((eb) => ({ failedLoginCount: eb("failedLoginCount", "+", 1) }))
    .where("id", "=", userId)
    .returning("failedLoginCount")
    .executeTakeFirstOrThrow();
  await recordEvent(db, now, { kind: "login_failed", meta, userId });
  if (row.failedLoginCount >= MAX_FAILED_LOGINS) {
    const minutes = await lockMinutes(db, userId, now);
    await db
      .updateTable("users")
      .set({ failedLoginCount: 0, lockedUntil: plus(now, minutes * 60_000) })
      .where("id", "=", userId)
      .execute();
    await recordEvent(db, now, { kind: "locked", meta, userId });
    throw lockedError(minutes);
  }
}

/* ---------------------------------------------------------------- refresh */

export async function refresh(
  deps: AuthDeps,
  refreshToken: string,
  csrf: string | null,
  meta: Meta,
): Promise<{ issued: Issued }> {
  const now = deps.clock();
  const outcome = await deps.db.transaction().execute(async (tx) => {
    // The user's row before the session's, as whoever disables the account
    // takes them: either this new session is seen and ended, or it is refused.
    await tx
      .selectFrom("users")
      .select("id")
      .where("id", "=", (eb) =>
        eb.selectFrom("sessions").select("userId").where("refreshTokenHash", "=", hashToken(refreshToken)),
      )
      .forShare()
      .execute();
    const row = await tx
      .selectFrom("sessions")
      .innerJoin("users", "users.id", "sessions.userId")
      .select([
        "sessions.id as id",
        "sessions.familyId as familyId",
        "sessions.familyStartedAt as familyStartedAt",
        "sessions.replacedBy as replacedBy",
        "sessions.revokedAt as revokedAt",
        "sessions.expiresAt as expiresAt",
        "sessions.ip as ip",
        "sessions.userAgent as userAgent",
        "users.id as userId",
        "users.isActive as isActive",
        "users.mustChangePassword as mustChangePassword",
      ])
      .where("sessions.refreshTokenHash", "=", hashToken(refreshToken))
      .forUpdate("sessions")
      .executeTakeFirst();
    if (!row) return { kind: "denied" as const };

    if (row.replacedBy !== null) {
      // A token that was already exchanged. Two tabs racing share an IP and
      // a browser and arrive within seconds: give the second a sibling
      // session. Anything else is a stolen or replayed token.
      const rotatedAt = row.revokedAt ?? now;
      const sameClient =
        row.ip === meta.ip && (row.userAgent ?? null) === cut(meta.userAgent, 300);
      const inGrace = now.getTime() - rotatedAt.getTime() <= REFRESH_GRACE_MS;
      if (!(sameClient && inGrace && row.isActive && row.expiresAt > now)) {
        await revokeFamily(tx, row.familyId, "reuse", now);
        await recordEvent(tx, now, { kind: "refresh_reuse", meta, userId: row.userId });
        return { kind: "reuse" as const };
      }
    } else if (row.revokedAt !== null || row.expiresAt <= now || !row.isActive) {
      return { kind: "denied" as const };
    }

    const family = { id: row.familyId, startedAt: row.familyStartedAt };
    const next = await openSession(
      tx,
      deps,
      { id: row.userId, mustChangePassword: row.mustChangePassword },
      now,
      meta,
      csrf,
      family,
    );
    if (row.replacedBy === null)
      await tx
        .updateTable("sessions")
        .set({ replacedBy: next.sessionId, revokedAt: now, revokeReason: "rotated", lastUsedAt: now })
        .where("id", "=", row.id)
        .execute();
    return { kind: "ok" as const, issued: next.issued };
  });
  // Reuse commits its revocation first, then answers like any other denial.
  if (outcome.kind !== "ok") throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
  return { issued: outcome.issued };
}

/* ----------------------------------------------------------- per request */

/** The session behind an access token, or null when it is no longer valid. */
export async function authenticate(
  deps: AuthDeps,
  accessToken: string,
): Promise<AuthState | null> {
  const now = deps.clock();
  const claims = verifyAccess(deps.jwtSecret, accessToken, now);
  if (!claims) return null;
  const row = await deps.db
    .selectFrom("sessions")
    .innerJoin("users", "users.id", "sessions.userId")
    .select([
      "sessions.id as sid",
      "sessions.revokedAt as revokedAt",
      "sessions.revokeReason as revokeReason",
      "sessions.expiresAt as expiresAt",
      "users.id as userId",
      "users.isActive as isActive",
      "users.mustChangePassword as mustChangePassword",
    ])
    .where("sessions.id", "=", claims.sid)
    .where("sessions.userId", "=", claims.sub)
    .executeTakeFirst();
  if (!row || !row.isActive || row.expiresAt <= now) return null;
  // A session that was only exchanged for a fresh one is still good until
  // its short token ends; any other revocation is immediate.
  if (row.revokedAt !== null && row.revokeReason !== "rotated") return null;
  return { userId: row.userId, sessionId: row.sid, mustChangePassword: row.mustChangePassword };
}

/* ------------------------------------------------------- logout, password */

export async function logout(deps: AuthDeps, auth: AuthState, meta: Meta): Promise<void> {
  const now = deps.clock();
  await deps.db.transaction().execute(async (tx) => {
    const s = await tx
      .selectFrom("sessions")
      .select("familyId")
      .where("id", "=", auth.sessionId)
      .executeTakeFirst();
    if (s) await revokeFamily(tx, s.familyId, "logout", now);
    await recordEvent(tx, now, { kind: "logout", meta, userId: auth.userId });
  });
}

/** Rule for a new password: length, not the email or name, not a common one. */
export function newPasswordProblem(
  password: string,
  who: { email: string; fullName: string },
): string | null {
  const why = passwordProblem(password, who);
  if (why) return why;
  if (isCommonPassword(password)) return "كلمة المرور هذه شائعة جداً؛ اختر غيرها";
  return null;
}

export async function changePassword(
  deps: AuthDeps,
  auth: AuthState,
  input: { currentPassword: string; newPassword: string },
  meta: Meta,
): Promise<{ issued: Issued }> {
  const { db } = deps;
  const now = deps.clock();
  const user = await db
    .selectFrom("users")
    .selectAll()
    .where("id", "=", auth.userId)
    .executeTakeFirstOrThrow();
  // A stolen session must not be a free guessing oracle for the password.
  if (!user.passwordHash || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
    await registerFailure(db, user.id, now, meta);
    throw new AppError("validation", "كلمة المرور الحالية غير صحيحة");
  }
  const why = newPasswordProblem(input.newPassword, user);
  if (why) throw new AppError("validation", why);
  if (input.newPassword === input.currentPassword)
    throw new AppError("validation", "اختر كلمة مرور مختلفة عن الحالية");

  const passwordHash = await hashPassword(input.newPassword);
  const { issued } = await db.transaction().execute(async (tx) => {
    await tx
      .updateTable("users")
      .set({
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: now,
        failedLoginCount: 0,
        lockedUntil: null,
      })
      .where("id", "=", user.id)
      .execute();
    // Every session ends, this one included; the caller continues on a fresh,
    // unrestricted one.
    await revokeUserSessions(tx, user.id, "password_changed", now);
    const s = await openSession(tx, deps, { id: user.id, mustChangePassword: false }, now, meta, null);
    await recordEvent(tx, now, { kind: "password_changed", meta, userId: user.id, actorId: user.id });
    return s;
  });
  return { issued };
}

/* ------------------------------------------------- owner and CLI actions */

const tempPassword = () => generateTemporaryPassword((n) => crypto.randomInt(n));

/** A new temporary password for `userId`; ends all of their sessions. Returned once. */
export async function resetPassword(
  deps: AuthDeps,
  userId: string,
  actorId: string,
  meta: Meta,
): Promise<string> {
  const now = deps.clock();
  return deps.db.transaction().execute((tx) => resetPasswordIn(tx, { userId, actorId, now, meta }));
}

type OwnerAction = { userId: string; actorId: string; now: Date; meta: Meta };

/** `resetPassword` inside the caller's transaction. */
export async function resetPasswordIn(tx: Tx, { userId, actorId, now, meta }: OwnerAction): Promise<string> {
  const password = tempPassword();
  const passwordHash = await hashPassword(password);
  const r = await tx
    .updateTable("users")
    .set({ passwordHash, mustChangePassword: true, passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null })
    .where("id", "=", userId)
    .executeTakeFirst();
  if (Number(r.numUpdatedRows) !== 1) throw new AppError("not_found", "المستخدم غير موجود");
  await revokeUserSessions(tx, userId, "password_reset", now);
  await recordEvent(tx, now, { kind: "password_reset_by_owner", meta, userId, actorId });
  return password;
}

/** Ends a lock before its time, inside the caller's transaction. */
export async function unlockIn(tx: Tx, { userId, actorId, now, meta }: OwnerAction): Promise<void> {
  const r = await tx
    .updateTable("users")
    .set({ failedLoginCount: 0, lockedUntil: null })
    .where("id", "=", userId)
    .executeTakeFirst();
  if (Number(r.numUpdatedRows) !== 1) throw new AppError("not_found", "المستخدم غير موجود");
  await recordEvent(tx, now, { kind: "unlock", meta, userId, actorId });
}

/** A new account with a temporary password (returned once), as the owner's CLI and users.create need. */
export async function createUserWithPassword(
  now: Date,
  tx: Tx | Db,
  input: { fullName: string; email: string; phone: string | null; createdBy: string },
): Promise<{ userId: string; temporaryPassword: string }> {
  const password = tempPassword();
  const row = await tx
    .insertInto("users")
    .values({
      fullName: input.fullName,
      email: input.email.trim(),
      phone: input.phone,
      createdBy: input.createdBy,
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
      passwordChangedAt: now,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { userId: row.id, temporaryPassword: password };
}
