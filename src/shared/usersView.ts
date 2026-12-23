/**
 * The «المستخدمون» list from plain rows (DEC-031): the mock and the server
 * read the rows, this puts them together, so the two cannot differ. Pure.
 */
import type { Branch, Id, Role, User, UserRole, UsersView } from "./schemas";
import {
  ASSIGNABLE_ROLE_KEYS,
  assignmentFrom,
  disableBlocker,
  type Assignment,
  type UserFacts,
} from "./userRules";

export type RoleRow = Pick<UserRole, "userId" | "roleId" | "scopeType" | "scopeId">;
type RoleName = Pick<Role, "id" | "key" | "name">;
/** An account's lock in force and its failed sign-ins of the last 24 hours. */
export type SignInState = { lockedUntil: string | null; failedLogins: number };

const keyed = (rows: readonly RoleRow[], roles: readonly RoleName[]) =>
  rows.flatMap((r) => {
    const roleKey = roles.find((x) => x.id === r.roleId)?.key;
    return roleKey ? [{ ...r, roleKey }] : [];
  });

export const assignmentOfUser = (
  userId: Id,
  rows: readonly RoleRow[],
  roles: readonly RoleName[],
): Assignment => assignmentFrom(keyed(rows, roles).filter((r) => r.userId === userId));

export function factsOf(
  users: readonly Pick<User, "id" | "isActive">[],
  rows: readonly RoleRow[],
  roles: readonly RoleName[],
): UserFacts[] {
  const owners = new Set(
    keyed(rows, roles)
      .filter((r) => r.roleKey === "owner" && r.scopeType === "school")
      .map((r) => r.userId),
  );
  return users.map((u) => ({
    id: u.id,
    isActive: u.isActive,
    isOwner: owners.has(u.id),
  }));
}

export function buildUsersView(d: {
  users: readonly User[];
  userRoles: readonly RoleRow[];
  roles: readonly RoleName[];
  branches: readonly Pick<Branch, "id" | "name">[];
  signIn: ReadonlyMap<Id, SignInState>;
  /** Who is looking. */
  meId: Id;
}): UsersView {
  const facts = factsOf(d.users, d.userRoles, d.roles);
  const items = d.users.map((user) => {
    const held = new Set(
      d.userRoles.filter((r) => r.userId === user.id).map((r) => r.roleId),
    );
    const assignment = assignmentOfUser(user.id, d.userRoles, d.roles);
    const mine = facts.find((f) => f.id === user.id);
    return {
      user,
      ...assignment,
      roleNames: d.roles.filter((r) => held.has(r.id)).map((r) => r.name),
      branchNames: assignment.branchIds.map(
        (id) => d.branches.find((b) => b.id === id)?.name ?? "",
      ),
      isSelf: user.id === d.meId,
      disableBlocker:
        user.isActive && mine ? disableBlocker(mine, d.meId, facts) : null,
      lastLoginAt: user.lastLoginAt,
      lockedUntil: d.signIn.get(user.id)?.lockedUntil ?? null,
      failedLogins: d.signIn.get(user.id)?.failedLogins ?? 0,
    };
  });
  return {
    items: items.sort(
      (a, b) =>
        Number(b.user.isActive) - Number(a.user.isActive) ||
        a.user.fullName.localeCompare(b.user.fullName, "ar"),
    ),
    roles: ASSIGNABLE_ROLE_KEYS.flatMap((key) => {
      const r = d.roles.find((x) => x.key === key);
      return r ? [{ key, name: r.name }] : [];
    }),
  };
}
