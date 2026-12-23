/**
 * User accounts in the mock "database" (DEC-031): create, edit, disable.
 * A user holds one assignable role, written as one UserRole row per scope
 * (school, or each branch). Roles of modules still deferred (a teacher's
 * sections) are left as they are. Callers run these in `k.transaction`.
 */
import {
  UserInput,
  type CreatedUser,
  type TemporaryPassword,
  type Id,
  type ScopeType,
  type User,
} from "@/shared/schemas";
import { conflict, forbidden, notFound, validation } from "@/shared/errors";
import {
  generateTemporaryPassword,
  passwordProblem,
} from "@/shared/password";
import { isE164 } from "@/shared/phone";
import {
  assignmentOfInput,
  disableBlocker,
  EMAIL_TAKEN_MESSAGE,
  emailTaken,
  isAssignableRole,
  raiseBlocker,
  roleAlwaysSchoolWide,
  roleChangeBlocker,
  scopeProblem,
  SELF_RESET_MESSAGE,
} from "@/shared/userRules";
import { assignmentOfUser, factsOf } from "@/shared/usersView";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";

const assignmentOf = (db: MockDb, userId: Id) =>
  assignmentOfUser(userId, db.userRoles, db.roles);

const userFacts = (db: MockDb) => factsOf(db.users, db.userRoles, db.roles);

/** Throws when the change would raise its author (see `raiseBlocker`). */
function assertNotRaising(ctx: OpContext, id: Id | null, next: UserInput | null) {
  const { db } = ctx;
  const facts = userFacts(db);
  const actor = facts.find((f) => f.id === ctx.actorId);
  const target = facts.find((f) => f.id === id);
  if (!actor) throw forbidden();
  const why = raiseBlocker(
    actor,
    target ? { facts: target, assignment: assignmentOf(db, target.id) } : null,
    next && assignmentOfInput(next),
  );
  if (why) throw forbidden(why);
}

function parse(raw: unknown): UserInput {
  const r = UserInput.safeParse(raw);
  if (!r.success)
    throw validation(r.error.issues[0]?.message ?? "راجع بيانات المستخدم", r.error.issues);
  return r.data;
}

function checkInput(db: MockDb, input: UserInput, exceptId?: Id) {
  if (input.phone !== null && !isE164(input.phone))
    throw validation("اكتب رقم الهاتف بصيغة صحيحة");
  if (emailTaken(db.users, input.email, exceptId))
    throw conflict(EMAIL_TAKEN_MESSAGE);
  const why = scopeProblem(input.roleKey, input);
  if (why) throw validation(why);
  const unknown = input.branchIds.find(
    (id) => !db.branches.some((b) => b.id === id && b.archivedAt === null),
  );
  if (!roleAlwaysSchoolWide(input.roleKey) && unknown)
    throw validation("اختر فروعاً موجودة");
}

/** Replaces the user's assignable role rows with the chosen role and scope. */
function writeAssignment(ctx: OpContext, userId: Id, input: UserInput) {
  const { db } = ctx;
  const role = db.roles.find((r) => r.key === input.roleKey);
  if (!role) throw notFound("الدور");
  db.userRoles = db.userRoles.filter((ur) => {
    if (ur.userId !== userId) return true;
    const key = db.roles.find((r) => r.id === ur.roleId)?.key;
    return key === undefined || !isAssignableRole(key);
  });
  const { allBranches, branchIds } = assignmentOfInput(input);
  const scopes: { scopeType: ScopeType; scopeId: Id | null }[] = allBranches
    ? [{ scopeType: "school", scopeId: null }]
    : branchIds.map((id) => ({ scopeType: "branch", scopeId: id }));
  for (const s of scopes)
    db.userRoles.push({
      id: ctx.newId(),
      userId,
      roleId: role.id,
      scopeType: s.scopeType,
      scopeId: s.scopeId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    });
}

/** The demo's source of randomness: still the browser's crypto, never Math.random. */
const randomInt = (max: number): number => {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  do crypto.getRandomValues(buf);
  while ((buf[0] ?? 0) >= limit);
  return (buf[0] ?? 0) % max;
};

export function createUser(ctx: OpContext, raw: UserInput): CreatedUser {
  const input = parse(raw);
  const { db } = ctx;
  checkInput(db, input);
  assertNotRaising(ctx, null, input);
  const user: User = {
    id: ctx.newId(),
    fullName: input.fullName,
    email: input.email.trim(),
    phone: input.phone,
    employeeId: null,
    isActive: true,
    lastLoginAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.users.push(user);
  db.mustChangePassword.push(user.id);
  writeAssignment(ctx, user.id, input);
  // The temporary password is returned once and never written to the log.
  writeAudit(ctx, {
    action: "user.create",
    entityType: "user",
    entityId: user.id,
    branchId: null,
    after: { ...user, ...assignmentOf(db, user.id) },
  });
  return { user, temporaryPassword: generateTemporaryPassword(randomInt) };
}

/** A new temporary password for another user (03-auth-security §3). */
export function resetUserPassword(
  ctx: OpContext,
  id: Id,
): TemporaryPassword {
  const { db } = ctx;
  const user = db.users.find((u) => u.id === id);
  if (!user) throw notFound("المستخدم");
  if (id === ctx.actorId)
    throw forbidden(SELF_RESET_MESSAGE);
  assertNotRaising(ctx, id, null);
  if (!db.mustChangePassword.includes(id)) db.mustChangePassword.push(id);
  db.accountLocks = db.accountLocks.filter((l) => l.userId !== id);
  user.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "user.reset_password",
    entityType: "user",
    entityId: id,
    branchId: null,
  });
  return { temporaryPassword: generateTemporaryPassword(randomInt) };
}

/** The signed-in user's own change; clears the temporary flag. */
export function changeOwnPassword(
  ctx: OpContext,
  input: { currentPassword: string; newPassword: string },
): void {
  const { db } = ctx;
  const user = db.users.find((u) => u.id === ctx.actorId);
  if (!user) throw notFound("المستخدم");
  const why = passwordProblem(input.newPassword, {
    email: user.email,
    fullName: user.fullName,
  });
  if (why) throw validation(why);
  if (input.newPassword === input.currentPassword)
    throw validation("اختر كلمة مرور مختلفة عن الحالية.");
  db.mustChangePassword = db.mustChangePassword.filter((x) => x !== user.id);
  user.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "user.change_password",
    entityType: "user",
    entityId: user.id,
    branchId: null,
  });
}

export function updateUser(ctx: OpContext, id: Id, raw: UserInput): User {
  const input = parse(raw);
  const { db } = ctx;
  const user = db.users.find((u) => u.id === id);
  if (!user) throw notFound("المستخدم");
  checkInput(db, input, id);
  assertNotRaising(ctx, id, input);
  const facts = userFacts(db);
  const me = facts.find((f) => f.id === id);
  const why = me && roleChangeBlocker(me, input.roleKey, ctx.actorId, facts);
  if (why) throw conflict(why);

  const before = { ...user, ...assignmentOf(db, id) };
  Object.assign(user, {
    fullName: input.fullName,
    email: input.email.trim(),
    phone: input.phone,
    updatedAt: ctx.now,
  });
  writeAssignment(ctx, id, input);
  writeAudit(ctx, {
    action: "user.update",
    entityType: "user",
    entityId: id,
    branchId: null,
    before,
    after: { ...user, ...assignmentOf(db, id) },
  });
  return user;
}

export function setUserActive(ctx: OpContext, id: Id, active: boolean): User {
  const { db } = ctx;
  const user = db.users.find((u) => u.id === id);
  if (!user) throw notFound("المستخدم");
  assertNotRaising(ctx, id, null);
  if (user.isActive === active) return user;
  if (!active) {
    const facts = userFacts(db);
    const me = facts.find((f) => f.id === id);
    const why = me && disableBlocker(me, ctx.actorId, facts);
    if (why) throw conflict(why);
  }
  const before = { ...user };
  user.isActive = active;
  user.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: active ? "user.enable" : "user.disable",
    entityType: "user",
    entityId: id,
    branchId: null,
    before,
    after: user,
  });
  return user;
}

/** Ends the lock after wrong passwords; an account that is not locked stays as it is. */
export function unlockUser(ctx: OpContext, id: Id): void {
  const { db } = ctx;
  if (!db.users.some((u) => u.id === id)) throw notFound("المستخدم");
  assertNotRaising(ctx, id, null);
  const lock = db.accountLocks.find((l) => l.userId === id && l.lockedUntil > ctx.now);
  if (!lock) return;
  db.accountLocks = db.accountLocks.filter((l) => l.userId !== id);
  writeAudit(ctx, {
    action: "user.unlock",
    entityType: "user",
    entityId: id,
    branchId: null,
    before: { lockedUntil: lock.lockedUntil },
    after: { lockedUntil: null },
  });
}
