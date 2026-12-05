import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { Id, UpdateGuardianInput } from "@/shared/schemas";
import { services, type GuardianListParams } from "@/services";
import { queryKeys } from "./keys";
import { useQueryScope } from "./scope";

export function useGuardians(params: GuardianListParams = {}) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.guardians.list(s, params),
    queryFn: () => services.guardians.list(params),
    enabled: s.userId !== null,
    placeholderData: keepPreviousData,
  });
}

export function useGuardian(id: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.guardians.detail(s, id ?? ""),
    queryFn: () => services.guardians.get(id ?? ""),
    enabled: s.userId !== null && id !== null,
  });
}

export function useUpdateGuardian() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input: UpdateGuardianInput }) =>
      services.guardians.update(id, input),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.guardians.all }),
        qc.invalidateQueries({ queryKey: queryKeys.students.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}
