import { forbidden } from "@/shared/errors";
import { disableBlocker, ASSIGNABLE_ROLE_KEYS } from "@/shared/userRules";
import type { PermissionAction, UserListItem } from "@/shared/schemas";
import {
  assignmentOf,
  createUser,
  resetUserPassword,
  setUserActive,
  updateUser,
  userFacts,
} from "@/mocks/ops/users";
import type { UsersRepository } from "../contracts";
import type { Kernel } from "./kernel";

/** The owner's school-wide right: accounts are not scoped to a branch. */
export function mockUsers(k: Kernel): UsersRepository {
  const schoolWide = (action: PermissionAction) => {
    const a = k.actor();
    const ok = a.grants.some(
      (g) =>
        g.resource === "users" &&
        g.action === action &&
        g.scopeType === "school",
    );
    if (!ok) throw forbidden();
    return a;
  };

  return {
    list: () =>
      k.run(() => {
        const { user: me } = schoolWide("view");
        const db = k.db();
        const facts = userFacts(db);
        const items: UserListItem[] = db.users.map((u) => {
          const asg = assignmentOf(db, u.id);
          const f = facts.find((x) => x.id === u.id);
          const roleIds = new Set(
            db.userRoles.filter((r) => r.userId === u.id).map((r) => r.roleId),
          );
          return {
            user: u,
            roleKey: asg.roleKey,
            roleNames: db.roles
              .filter((r) => roleIds.has(r.id))
              .map((r) => r.name),
            allBranches: asg.allBranches,
            branchIds: asg.branchIds,
            branchNames: asg.branchIds.map(
              (id) => db.branches.find((b) => b.id === id)?.name ?? "",
            ),
            isSelf: u.id === me.id,
            disableBlocker:
              u.isActive && f ? disableBlocker(f, me.id, facts) : null,
            lastLoginAt: u.lastLoginAt,
          };
        });
        return {
          items: items.sort(
            (a, b) =>
              Number(b.user.isActive) - Number(a.user.isActive) ||
              a.user.fullName.localeCompare(b.user.fullName, "ar"),
          ),
          roles: ASSIGNABLE_ROLE_KEYS.flatMap((key) => {
            const r = db.roles.find((x) => x.key === key);
            return r ? [{ key, name: r.name }] : [];
          }),
        };
      }),

    create: (input) =>
      k.run(() => {
        schoolWide("create");
        return k.transaction(() => createUser(k.opContext(), input));
      }),

    update: (id, input) =>
      k.run(() => {
        schoolWide("update");
        return k.transaction(() => updateUser(k.opContext(), id, input));
      }),

    setActive: (id, active) =>
      k.run(() => {
        schoolWide("update");
        return k.transaction(() => setUserActive(k.opContext(), id, active));
      }),

    resetPassword: (id) =>
      k.run(() => {
        schoolWide("update");
        return k.transaction(() => resetUserPassword(k.opContext(), id));
      }),
  };
}
