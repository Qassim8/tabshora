/**
 * User accounts in the mock "database" (DEC-031): create, edit, disable.
 * A user holds one assignable role, written as one UserRole row per scope
 * (school, or each branch). Roles of modules still deferred (a teacher's
 * sections) are left as they are. Callers run these in `k.transaction`.
 */
import {
  UserInput,
  type Id,
  type Role,
  type ScopeType,
  type User,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import { isE164 } from "@/shared/phone";
import {
  disableBlocker,
  emailTaken,
  isAssignableRole,
  roleAlwaysSchoolWide,
  roleChangeBlocker,
  scopeProblem,
  type UserFacts,
} from "@/shared/userRules";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";

export const roleByKey = (db: MockDb, key: string): Role | undefined =>
  db.roles.find((r) => r.key === key);

const roleKeyOf = (db: MockDb, roleId: Id) =>
  db.roles.find((r) => r.id === roleId)?.key ?? null;

/** The assignable role a user holds (the first), with where it applies. */
export function assignmentOf(db: MockDb, userId: Id) {
  const rows = db.userRoles.filter((ur) => {
    const key = roleKeyOf(db, ur.roleId);
    return ur.userId === userId && key !== null && isAssignableRole(key);
  });
  const first = rows[0];
  if (!first) return { roleKey: null, allBranches: false, branchIds: [] as Id[] };
  const roleKey = roleKeyOf(db, first.roleId);
  const mine = rows.filter((r) => r.roleId === first.roleId);
  return {
    roleKey,
    allBranches: mine.some((r) => r.scopeType === "school"),
    branchIds: mine.flatMap((r) => (r.scopeId ? [r.scopeId] : [])),
  };
}

export function userFacts(db: MockDb): UserFacts[] {
  const ownerRole = roleByKey(db, "owner");
  return db.users.map((u) => ({
    id: u.id,
    isActive: u.isActive,
    isOwner: db.userRoles.some(
      (ur) =>
        ur.userId === u.id &&
        ur.roleId === ownerRole?.id &&
        ur.scopeType === "school",
    ),
  }));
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
    throw conflict("هذا البريد مستخدم لحساب آخر");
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
  const role = roleByKey(db, input.roleKey);
  if (!role) throw notFound("الدور");
  db.userRoles = db.userRoles.filter((ur) => {
    if (ur.userId !== userId) return true;
    const key = roleKeyOf(db, ur.roleId);
    return !(key !== null && isAssignableRole(key));
  });
  const scopes: { scopeType: ScopeType; scopeId: Id | null }[] =
    roleAlwaysSchoolWide(input.roleKey) || input.allBranches
      ? [{ scopeType: "school", scopeId: null }]
      : input.branchIds.map((id) => ({ scopeType: "branch", scopeId: id }));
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

const describeAssignment = (db: MockDb, userId: Id) => assignmentOf(db, userId);

export function createUser(ctx: OpContext, raw: UserInput): User {
  const input = parse(raw);
  const { db } = ctx;
  checkInput(db, input);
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
  writeAssignment(ctx, user.id, input);
  writeAudit(ctx, {
    action: "user.create",
    entityType: "user",
    entityId: user.id,
    branchId: null,
    after: { ...user, ...describeAssignment(db, user.id) },
  });
  return user;
}

export function updateUser(ctx: OpContext, id: Id, raw: UserInput): User {
  const input = parse(raw);
  const { db } = ctx;
  const user = db.users.find((u) => u.id === id);
  if (!user) throw notFound("المستخدم");
  checkInput(db, input, id);
  const facts = userFacts(db);
  const me = facts.find((f) => f.id === id);
  const why = me && roleChangeBlocker(me, input.roleKey, ctx.actorId, facts);
  if (why) throw conflict(why);

  const before = { ...user, ...describeAssignment(db, id) };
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
    after: { ...user, ...describeAssignment(db, id) },
  });
  return user;
}

export function setUserActive(ctx: OpContext, id: Id, active: boolean): User {
  const { db } = ctx;
  const user = db.users.find((u) => u.id === id);
  if (!user) throw notFound("المستخدم");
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
