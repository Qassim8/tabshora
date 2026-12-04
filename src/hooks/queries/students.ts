import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  Id,
  RegisterStudentInput,
  UpdateStudentInput,
} from "@/shared/schemas";
import { services, type StudentListParams } from "@/services";
import { queryKeys } from "./keys";
import { hasYear, useQueryScope, yearOf } from "./scope";

type Scoped<T> = Omit<T, "branchId" | "academicYearId">;

export function useStudents(
  params: Scoped<StudentListParams> = {},
  options: { enabled?: boolean } = {},
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.students.list(s, params),
    queryFn: () =>
      services.students.list({
        ...params,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s) && (options.enabled ?? true),
    placeholderData: keepPreviousData,
  });
}

export function useStudent(id: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.students.detail(s, id ?? ""),
    queryFn: () => services.students.get(id ?? ""),
    enabled: s.userId !== null && id !== null,
  });
}

export function useGuardianSearch(query: string) {
  const s = useQueryScope();
  const q = query.trim();
  return useQuery({
    queryKey: queryKeys.students.guardians(s, q),
    queryFn: () => services.students.searchGuardians(q),
    enabled: s.userId !== null && q.length >= 2,
    staleTime: 30_000,
  });
}

export function useRegisterStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterStudentInput) =>
      services.students.register(input),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.students.all }),
        qc.invalidateQueries({ queryKey: queryKeys.academic.all }),
        qc.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}

export function useUpdateStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input: UpdateStudentInput }) =>
      services.students.update(id, input),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.students.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}
