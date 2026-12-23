/**
 * Who may do what to a user account (DEC-031): the roles the owner can give,
 * where each applies, and the rules that keep the school from locking itself
 * out. Pure; the service and the form use the same functions.
 */

import type { Grant, PermissionAction } from "./schemas/access";

/** Roles the owner picks from. Section- and route-scoped roles belong to modules still deferred. */
export const ASSIGNABLE_ROLE_KEYS = [
  "owner",
  "general_manager",
  "branch_manager",
  "accountant",
  "student_affairs",
  "finance_affairs",
] as const;
export type AssignableRoleKey = (typeof ASSIGNABLE_ROLE_KEYS)[number];

export const isAssignableRole = (key: string): key is AssignableRoleKey =>
  (ASSIGNABLE_ROLE_KEYS as readonly string[]).includes(key);

/** The owner always sees the whole school; the rest are given branches. */
export const roleAlwaysSchoolWide = (key: string): boolean => key === "owner";

export type ScopeChoice = { allBranches: boolean; branchIds: readonly string[] };

/** What is wrong with a role + branches choice, or null. */
export function scopeProblem(
  roleKey: string,
  scope: ScopeChoice,
): string | null {
  if (!isAssignableRole(roleKey)) return "اختر دوراً من القائمة";
  if (roleAlwaysSchoolWide(roleKey)) return null;
  if (!scope.allBranches && scope.branchIds.length === 0)
    return "اختر فرعاً واحداً على الأقل، أو «كل الفروع»";
  return null;
}

/**
 * Whether these grants manage accounts: `users` at school scope only. An
 * account is not a row of one branch, so a branch-scoped right is not enough.
 */
export const managesUsers = (
  grants: readonly Pick<Grant, "resource" | "action" | "scopeType">[],
  action: PermissionAction,
): boolean =>
  grants.some(
    (g) =>
      g.resource === "users" && g.action === action && g.scopeType === "school",
  );

/** The assignable role a user holds, and where it applies. */
export type Assignment = {
  roleKey: string | null;
  allBranches: boolean;
  branchIds: string[];
};

/**
 * One user's role rows as the form shows them. Roles the owner cannot give
 * (a teacher's sections) are not part of it; with several assignable roles
 * the first in the list's order counts.
 */
export function assignmentFrom(
  rows: readonly { roleKey: string; scopeType: string; scopeId: string | null }[],
): Assignment {
  const roleKey =
    ASSIGNABLE_ROLE_KEYS.find((k) => rows.some((r) => r.roleKey === k)) ?? null;
  const mine = rows.filter((r) => r.roleKey === roleKey);
  return {
    roleKey,
    allBranches: mine.some((r) => r.scopeType === "school"),
    branchIds: mine.flatMap((r) => (r.scopeId ? [r.scopeId] : [])),
  };
}

export type UserFacts = {
  id: string;
  isActive: boolean;
  /** The user holds the owner role (school scope). */
  isOwner: boolean;
};

export const LAST_OWNER_MESSAGE = "هذا آخر مالك للمدرسة؛ عيّن مالكاً آخر أولاً";
export const SELF_DISABLE_MESSAGE = "لا يمكنك تعطيل حسابك بنفسك";
export const SELF_DEMOTE_MESSAGE = "لا يمكنك إزالة دور المالك عن نفسك";
export const SELF_ROLE_MESSAGE =
  "لا يمكنك تغيير دورك أو فروعك بنفسك؛ اطلب ذلك من المالك";
export const OWNER_ONLY_MESSAGE =
  "حساب المالك ودوره يديرهما مالك فقط؛ اطلب ذلك منه";
export const SELF_RESET_MESSAGE =
  "غيّر كلمة مرورك من «تغيير كلمة المرور» في قائمة حسابك.";
export const EMAIL_TAKEN_MESSAGE = "هذا البريد مستخدم لحساب آخر";
/** A repeated request whose answer held a temporary password: it is not kept. */
export const PASSWORD_SHOWN_ONCE_MESSAGE =
  "تم هذا الطلب من قبل، وكلمة المرور المؤقتة لا تظهر إلا مرة واحدة. أنشئ له «كلمة مرور جديدة» من بطاقته";

const activeOwners = (users: readonly UserFacts[]) =>
  users.filter((u) => u.isActive && u.isOwner);

/** Why this user cannot be disabled now, or null. */
export function disableBlocker(
  target: UserFacts,
  actorId: string,
  users: readonly UserFacts[],
): string | null {
  if (target.id === actorId) return SELF_DISABLE_MESSAGE;
  if (
    target.isActive &&
    target.isOwner &&
    activeOwners(users).every((o) => o.id === target.id)
  )
    return LAST_OWNER_MESSAGE;
  return null;
}

/** Why this user's role cannot become `newRoleKey`, or null. */
export function roleChangeBlocker(
  target: UserFacts,
  newRoleKey: string,
  actorId: string,
  users: readonly UserFacts[],
): string | null {
  if (!target.isOwner || newRoleKey === "owner") return null;
  if (target.id === actorId) return SELF_DEMOTE_MESSAGE;
  if (target.isActive && activeOwners(users).every((o) => o.id === target.id))
    return LAST_OWNER_MESSAGE;
  return null;
}

const sameAssignment = (a: Assignment, b: Assignment): boolean =>
  a.roleKey === b.roleKey &&
  a.allBranches === b.allBranches &&
  (a.allBranches ||
    [...new Set(a.branchIds)].sort().join() ===
      [...new Set(b.branchIds)].sort().join());

/**
 * Nobody raises themselves: only an owner gives the owner role or touches an
 * owner's account (a new password for an owner would be a way in), and who is
 * not an owner cannot change their own role or branches. `target` is null for
 * a new account; `next` is null when the role is not being changed.
 */
export function raiseBlocker(
  actor: UserFacts,
  target: { facts: UserFacts; assignment: Assignment } | null,
  next: Assignment | null,
): string | null {
  if (actor.isOwner) return null;
  if (target?.facts.isOwner || next?.roleKey === "owner")
    return OWNER_ONLY_MESSAGE;
  if (
    target?.facts.id === actor.id &&
    next &&
    !sameAssignment(target.assignment, next)
  )
    return SELF_ROLE_MESSAGE;
  return null;
}

/** What a role + branches choice becomes: the owner is always school-wide. */
export function assignmentOfInput(input: {
  roleKey: string;
  allBranches: boolean;
  branchIds: readonly string[];
}): Assignment {
  const allBranches = roleAlwaysSchoolWide(input.roleKey) || input.allBranches;
  return {
    roleKey: input.roleKey,
    allBranches,
    branchIds: allBranches ? [] : [...new Set(input.branchIds)],
  };
}

/** The email is the login: unique among accounts, whatever the case. */
export const emailTaken = (
  users: readonly { id: string; email: string }[],
  email: string,
  exceptId?: string,
): boolean =>
  users.some(
    (u) =>
      u.id !== exceptId &&
      u.email.trim().toLowerCase() === email.trim().toLowerCase(),
  );
