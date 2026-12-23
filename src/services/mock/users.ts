import { conflict, forbidden } from "@/shared/errors";
import { managesUsers, PASSWORD_SHOWN_ONCE_MESSAGE } from "@/shared/userRules";
import { buildUsersView } from "@/shared/usersView";
import type { Id, PermissionAction } from "@/shared/schemas";
import {
  createUser,
  resetUserPassword,
  setUserActive,
  unlockUser,
  updateUser,
} from "@/mocks/ops/users";
import type { UsersRepository } from "../contracts";
import type { Kernel } from "./kernel";

/** The owner's school-wide right: accounts are not scoped to a branch. */
export function mockUsers(k: Kernel): UsersRepository {
  const manager = (action: PermissionAction) => {
    const a = k.actor();
    if (!managesUsers(a.grants, action)) throw forbidden();
    return a;
  };
  const write = <T>(action: PermissionAction, route: string, key: Id, body: unknown, fn: () => T) =>
    k.write(route, key, body, () => {
      manager(action);
      return k.transaction(fn);
    });

  /**
   * Like the server: the temporary password is not part of the stored answer,
   * so a repeat of the same key cannot show it (02-api §7.10).
   */
  const revealOnce = async <T extends object>(
    call: (reveal: (password: string) => void) => Promise<T>,
  ) => {
    const shown: { password?: string } = {};
    const answer = await call((p) => {
      shown.password = p;
    });
    if (shown.password === undefined) throw conflict(PASSWORD_SHOWN_ONCE_MESSAGE);
    return { ...answer, temporaryPassword: shown.password };
  };

  return {
    list: () =>
      k.run(() => {
        const { user: me } = manager("view");
        const db = k.db();
        const now = k.now().toISOString();
        return buildUsersView({
          users: db.users,
          userRoles: db.userRoles,
          roles: db.roles,
          branches: db.branches,
          signIn: new Map(
            db.accountLocks
              .filter((l) => l.lockedUntil > now)
              .map((l) => [l.userId, l]),
          ),
          meId: me.id,
        });
      }),

    create: (input, key) =>
      revealOnce((reveal) =>
        write("create", "createUser", key, input, () => {
          const { user, temporaryPassword } = createUser(k.opContext(), input);
          reveal(temporaryPassword);
          return { user };
        }),
      ),

    update: (id, input, key) =>
      write("update", "updateUser", key, { id, input }, () =>
        updateUser(k.opContext(), id, input),
      ),

    setActive: (id, active, key) =>
      write("update", "setUserActive", key, { id, active }, () =>
        setUserActive(k.opContext(), id, active),
      ),

    resetPassword: (id, key) =>
      revealOnce((reveal) =>
        write("update", "resetUserPassword", key, { id }, () => {
          reveal(resetUserPassword(k.opContext(), id).temporaryPassword);
          return {};
        }),
      ),

    unlock: (id, key) =>
      write("update", "unlockUser", key, { id }, () =>
        unlockUser(k.opContext(), id),
      ),
  };
}
