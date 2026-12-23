/**
 * User accounts (docs/server/02-api.md §7.10, 03-auth-security.md §3-§4). The
 * rules are the shared ones (`shared/userRules.ts`, `shared/usersView.ts`),
 * the messages the mock's (`mocks/ops/users.ts`). Every write is one
 * transaction with its key and its audit row, one at a time in the whole
 * school (`tabshora:users`), so "the last owner" is never decided on a stale
 * list. A temporary password leaves only in the first answer: the stored
 * answer, the audit log and the log lines never hold it.
 */
import { sql } from "kysely";
import { conflict, forbidden, notFound, validation } from "@/shared/errors";
import { isE164 } from "@/shared/phone";
import {
  UserInput,
  type CreatedUser,
  type Id,
  type PermissionAction,
  type TemporaryPassword,
  type User,
  type UsersView,
} from "@/shared/schemas";
import {
  assignmentOfInput,
  disableBlocker,
  EMAIL_TAKEN_MESSAGE,
  emailTaken,
  isAssignableRole,
  managesUsers,
  PASSWORD_SHOWN_ONCE_MESSAGE,
  raiseBlocker,
  roleAlwaysSchoolWide,
  roleChangeBlocker,
  scopeProblem,
  SELF_RESET_MESSAGE,
  type Assignment,
} from "@/shared/userRules";
import { assignmentOfUser, buildUsersView, factsOf, type RoleRow, type SignInState } from "@/shared/usersView";
import { userOf } from "../auth/me";
import { createUserWithPassword, resetPasswordIn, revokeUserSessions, unlockIn, type Meta } from "../auth/service";
import type { Db, Tx } from "../db";
import { SYSTEM_USER_ID } from "../db/systemRoles";
import { writeAudit } from "./audit";
import { loadActor } from "./grants";
import { runIdempotent } from "./idempotency";
import type { Ctx } from "./setup/common";

export type UsersCtx = Ctx & { meta: Meta };

const DAY_MS = 24 * 3600_000;

/** Every account but the system one, with the roles and who holds them. */
async function loadAll(q: Db | Tx) {
  const users = (
    await q.selectFrom("users").selectAll().where("id", "<>", SYSTEM_USER_ID).orderBy("createdAt").orderBy("id").execute()
  ).map((r) => ({ row: r, user: userOf(r) }));
  const roles = await q.selectFrom("roles").select(["id", "key", "name"]).orderBy("key").execute();
  const userRoles = (
    await q.selectFrom("userRoles").select(["userId", "roleId", "scopeType", "scopeId"]).orderBy("createdAt").orderBy("id").execute()
  ).map((r) => ({ ...r, scopeType: r.scopeType as RoleRow["scopeType"] }));
  return { users, roles, userRoles, facts: factsOf(users.map((u) => u.user), userRoles, roles) };
}
type All = Awaited<ReturnType<typeof loadAll>>;

/** `GET /users`. */
export async function listUsers(ctx: Ctx): Promise<UsersView> {
  if (!managesUsers(ctx.actor.grants, "view")) throw forbidden();
  const all = await loadAll(ctx.db);
  const branches = await ctx.db.selectFrom("branches").select(["id", "name"]).execute();
  const failed = await ctx.db
    .selectFrom("authEvents")
    .select((eb) => ["userId", eb.fn.countAll<number>().as("n")])
    .where("kind", "=", "login_failed")
    .where("userId", "is not", null)
    .where("at", ">", new Date(ctx.now.getTime() - DAY_MS))
    .groupBy("userId")
    .execute();
  const signIn = new Map<Id, SignInState>(
    all.users.map(({ row }) => [
      row.id,
      {
        lockedUntil: row.lockedUntil && row.lockedUntil > ctx.now ? row.lockedUntil.toISOString() : null,
        failedLogins: Number(failed.find((f) => f.userId === row.id)?.n ?? 0),
      },
    ]),
  );
  return buildUsersView({
    users: all.users.map((u) => u.user),
    userRoles: all.userRoles,
    roles: all.roles,
    branches,
    signIn,
    meId: ctx.actor.userId,
  });
}

/**
 * One write: its key, the lock, and the author's right read again under it
 * (someone may have just disabled them or taken the role away).
 */
async function write<T>(
  ctx: UsersCtx,
  a: { action: PermissionAction; key: string; route: string; body: unknown; status?: number },
  fn: (tx: Tx, all: All) => Promise<T>,
): Promise<T> {
  if (!managesUsers(ctx.actor.grants, a.action)) throw forbidden();
  const out = await runIdempotent(
    ctx.db,
    { userId: ctx.actor.userId, key: a.key, route: a.route, body: a.body, now: ctx.now },
    async (tx) => {
      await sql`select pg_advisory_xact_lock(hashtext('tabshora:users'))`.execute(tx);
      const all = await loadAll(tx);
      const me = all.facts.find((f) => f.id === ctx.actor.userId);
      if (!me?.isActive || !managesUsers((await loadActor(tx, me.id)).grants, a.action)) throw forbidden();
      return { status: a.status ?? 200, body: (await fn(tx, all)) ?? null };
    },
  );
  return out.body as T;
}

/**
 * For the two answers that show a temporary password. `reveal` keeps it out of
 * what `write` stores, so a repeat of the key has none to show and says so.
 */
async function revealOnce<T extends object>(
  run: (reveal: (password: string) => void) => Promise<T>,
): Promise<T & TemporaryPassword> {
  const shown: { password?: string } = {};
  const answer = await run((p) => {
    shown.password = p;
  });
  if (shown.password === undefined) throw conflict(PASSWORD_SHOWN_ONCE_MESSAGE);
  return { ...answer, temporaryPassword: shown.password };
}

const targetOf = (all: All, id: Id) => {
  const found = all.users.find((u) => u.user.id === id);
  if (!found) throw notFound("المستخدم");
  return { ...found, assignment: assignmentOfUser(id, all.userRoles, all.roles) };
};

const factOf = (all: All, id: Id) => {
  const f = all.facts.find((x) => x.id === id);
  if (!f) throw notFound("المستخدم");
  return f;
};

/** Throws when the change would raise its author (see `raiseBlocker`). */
function assertNotRaising(ctx: Ctx, all: All, id: Id | null, next: Assignment | null): void {
  const target = id === null ? null : { facts: factOf(all, id), assignment: targetOf(all, id).assignment };
  const why = raiseBlocker(factOf(all, ctx.actor.userId), target, next);
  if (why) throw forbidden(why);
}

function parse(raw: unknown): UserInput {
  const r = UserInput.safeParse(raw);
  if (!r.success) throw validation(r.error.issues[0]?.message ?? "راجع بيانات المستخدم", r.error.issues);
  return r.data;
}

async function checkInput(tx: Tx, all: All, input: UserInput, exceptId?: Id): Promise<void> {
  if (input.phone !== null && !isE164(input.phone)) throw validation("اكتب رقم الهاتف بصيغة صحيحة");
  if (emailTaken(all.users.map((u) => u.user), input.email, exceptId)) throw conflict(EMAIL_TAKEN_MESSAGE);
  const why = scopeProblem(input.roleKey, input);
  if (why) throw validation(why);
  if (roleAlwaysSchoolWide(input.roleKey) || input.branchIds.length === 0) return;
  const known = await tx
    .selectFrom("branches")
    .select("id")
    .where("id", "in", input.branchIds)
    .where("archivedAt", "is", null)
    .execute();
  if (input.branchIds.some((id) => !known.some((b) => b.id === id))) throw validation("اختر فروعاً موجودة");
}

/** Replaces the user's assignable role rows; roles of modules still deferred stay as they are. */
async function writeAssignment(tx: Tx, ctx: Ctx, all: All, userId: Id, next: Assignment): Promise<void> {
  const role = all.roles.find((r) => r.key === next.roleKey);
  if (!role) throw notFound("الدور");
  await tx
    .deleteFrom("userRoles")
    .where("userId", "=", userId)
    .where("roleId", "in", all.roles.filter((r) => isAssignableRole(r.key)).map((r) => r.id))
    .execute();
  const row = { userId, roleId: role.id, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now };
  await tx
    .insertInto("userRoles")
    .values(
      next.allBranches
        ? [{ ...row, scopeType: "school", scopeId: null }]
        : next.branchIds.map((id) => ({ ...row, scopeType: "branch", scopeId: id })),
    )
    .execute();
}

const audit = (tx: Tx, ctx: Ctx, action: string, id: Id, change: { before?: unknown; after?: unknown } = {}) =>
  writeAudit(tx, {
    actorId: ctx.actor.userId,
    action,
    entityType: "user",
    entityId: id,
    branchId: null,
    ...change,
    requestId: ctx.requestId,
  });

const readUser = async (tx: Tx, id: Id): Promise<User> =>
  userOf(await tx.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirstOrThrow());

/** `POST /users`. */
export async function createUser(ctx: UsersCtx, key: string, raw: unknown): Promise<CreatedUser> {
  if (!managesUsers(ctx.actor.grants, "create")) throw forbidden();
  const input = parse(raw);
  return revealOnce((reveal) =>
    write(ctx, { action: "create", key, route: "POST /users", body: input, status: 201 }, async (tx, all) => {
      const next = assignmentOfInput(input);
      await checkInput(tx, all, input);
      assertNotRaising(ctx, all, null, next);
      const { userId, temporaryPassword } = await createUserWithPassword(ctx.now, tx, {
        ...input,
        createdBy: ctx.actor.userId,
      });
      await writeAssignment(tx, ctx, all, userId, next);
      const user = await readUser(tx, userId);
      await audit(tx, ctx, "user.create", userId, { after: { ...user, ...next } });
      reveal(temporaryPassword);
      return { user };
    }),
  );
}

/** `PUT /users/:id`. */
export async function updateUser(ctx: UsersCtx, key: string, id: Id, raw: unknown): Promise<User> {
  if (!managesUsers(ctx.actor.grants, "update")) throw forbidden();
  const input = parse(raw);
  return write(ctx, { action: "update", key, route: "PUT /users/:id", body: { id, input } }, async (tx, all) => {
    const next = assignmentOfInput(input);
    const { user, assignment } = targetOf(all, id);
    await checkInput(tx, all, input, id);
    assertNotRaising(ctx, all, id, next);
    const why = roleChangeBlocker(factOf(all, id), input.roleKey, ctx.actor.userId, all.facts);
    if (why) throw conflict(why);
    await tx
      .updateTable("users")
      .set({ fullName: input.fullName, email: input.email.trim(), phone: input.phone, updatedAt: ctx.now })
      .where("id", "=", id)
      .execute();
    await writeAssignment(tx, ctx, all, id, next);
    const after = await readUser(tx, id);
    await audit(tx, ctx, "user.update", id, { before: { ...user, ...assignment }, after: { ...after, ...next } });
    return after;
  });
}

/** `POST /users/:id/active`. Disabling ends the user's sessions. */
export async function setUserActive(ctx: UsersCtx, key: string, id: Id, active: boolean): Promise<User> {
  return write(ctx, { action: "update", key, route: "POST /users/:id/active", body: { id, active } }, async (tx, all) => {
    const { user } = targetOf(all, id);
    assertNotRaising(ctx, all, id, null);
    if (user.isActive === active) return user;
    const why = active ? null : disableBlocker(factOf(all, id), ctx.actor.userId, all.facts);
    if (why) throw conflict(why);
    // The user's row first, then the sessions: a sign-in at the same moment waits for the row.
    await tx.updateTable("users").set({ isActive: active, updatedAt: ctx.now }).where("id", "=", id).execute();
    if (!active) await revokeUserSessions(tx, id, "disabled", ctx.now);
    const after = await readUser(tx, id);
    await audit(tx, ctx, active ? "user.enable" : "user.disable", id, { before: user, after });
    return after;
  });
}

/** `POST /users/:id/reset-password`. Ends the user's sessions and lifts a lock. */
export async function resetUserPassword(ctx: UsersCtx, key: string, id: Id): Promise<TemporaryPassword> {
  return revealOnce((reveal) =>
    write(ctx, { action: "update", key, route: "POST /users/:id/reset-password", body: { id } }, async (tx, all) => {
      targetOf(all, id);
      if (id === ctx.actor.userId) throw forbidden(SELF_RESET_MESSAGE);
      assertNotRaising(ctx, all, id, null);
      const password = await resetPasswordIn(tx, { userId: id, actorId: ctx.actor.userId, now: ctx.now, meta: ctx.meta });
      await audit(tx, ctx, "user.reset_password", id);
      reveal(password);
      return {};
    }),
  );
}

/** `POST /users/:id/unlock`. An account that is not locked stays as it is. */
export async function unlockUser(ctx: UsersCtx, key: string, id: Id): Promise<void> {
  await write(ctx, { action: "update", key, route: "POST /users/:id/unlock", body: { id }, status: 204 }, async (tx, all) => {
    const { row } = targetOf(all, id);
    assertNotRaising(ctx, all, id, null);
    if (!row.lockedUntil || row.lockedUntil <= ctx.now) return;
    await unlockIn(tx, { userId: id, actorId: ctx.actor.userId, now: ctx.now, meta: ctx.meta });
    await audit(tx, ctx, "user.unlock", id, {
      before: { lockedUntil: row.lockedUntil.toISOString() },
      after: { lockedUntil: null },
    });
  });
}
