/**
 * Who may do what to a user account (DEC-031): the roles the owner can give,
 * where each applies, and the rules that keep the school from locking itself
 * out. Pure; the service and the form use the same functions.
 */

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

export type UserFacts = {
  id: string;
  isActive: boolean;
  /** The user holds the owner role (school scope). */
  isOwner: boolean;
};

export const LAST_OWNER_MESSAGE = "هذا آخر مالك للمدرسة؛ عيّن مالكاً آخر أولاً";
export const SELF_DISABLE_MESSAGE = "لا يمكنك تعطيل حسابك بنفسك";
export const SELF_DEMOTE_MESSAGE = "لا يمكنك إزالة دور المالك عن نفسك";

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
