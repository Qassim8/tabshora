import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { services } from "@/services";
import type { ChangePasswordInput, Id, UserInput } from "@/shared/schemas";
import { queryKeys } from "./keys";
import { useQueryScope } from "./scope";

export function useUsers() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.users.list(s),
    queryFn: () => services.users.list(),
    enabled: s.userId !== null,
  });
}

/** Accounts feed the audit log and the people filters too. */
function useUsersMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Also after a failure: a lost answer may have been done on the server.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.users.all }),
        qc.invalidateQueries({ queryKey: queryKeys.session.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}

export const useCreateUser = () =>
  useUsersMutation((v: { input: UserInput; key: Id }) =>
    services.users.create(v.input, v.key),
  );

export const useUpdateUser = () =>
  useUsersMutation((v: { id: Id; input: UserInput; key: Id }) =>
    services.users.update(v.id, v.input, v.key),
  );

export const useSetUserActive = () =>
  useUsersMutation((v: { id: Id; active: boolean; key: Id }) =>
    services.users.setActive(v.id, v.active, v.key),
  );

/** Ends the lock after wrong passwords. */
export const useUnlockUser = () =>
  useUsersMutation((v: { id: Id; key: Id }) =>
    services.users.unlock(v.id, v.key),
  );

/** Demo sign-in: the email picks the account (the password is not checked). */
export function useLogin() {
  return useMutation({
    mutationFn: (v: { email: string; password: string }) =>
      services.session.login(v),
  });
}

/** A new temporary password for another user; shown once by the caller. */
export const useResetUserPassword = () =>
  useUsersMutation((v: { id: Id; key: Id }) =>
    services.users.resetPassword(v.id, v.key),
  );

/** The signed-in user's own password (also clears a temporary one). */
export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ChangePasswordInput) =>
      services.session.changePassword(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.session.all }),
  });
}

/** Ends the server session (API mode); the demo has no server session. */
export function useLogout() {
  return useMutation({ mutationFn: () => services.session.logout() });
}
