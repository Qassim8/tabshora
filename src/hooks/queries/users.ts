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
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.users.all }),
        qc.invalidateQueries({ queryKey: queryKeys.session.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}

export const useCreateUser = () =>
  useUsersMutation((input: UserInput) => services.users.create(input));

export const useUpdateUser = () =>
  useUsersMutation((v: { id: Id; input: UserInput }) =>
    services.users.update(v.id, v.input),
  );

export const useSetUserActive = () =>
  useUsersMutation((v: { id: Id; active: boolean }) =>
    services.users.setActive(v.id, v.active),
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
  useUsersMutation((id: Id) => services.users.resetPassword(id));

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
