import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Id,
  ReenrollStudentInput,
  TransferStudentInput,
  WithdrawStudentInput,
} from "@/shared/schemas";
import { services, type SettlementParams } from "@/services";
import { queryKeys } from "./keys";
import { useQueryScope } from "./scope";

/** Sections of any branch in a year (where a student may be moved to). */
export function useSectionsIn(branchId: Id | null, academicYearId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.academic.sectionsIn(
      s,
      branchId ?? "",
      academicYearId ?? "",
    ),
    queryFn: () =>
      services.academic.listSections({
        branchId,
        academicYearId: academicYearId ?? "",
        pageSize: 200,
      }),
    enabled: s.userId !== null && branchId !== null && academicYearId !== null,
  });
}

/** What happens to the charges of the closing enrollment (fees module on). */
export function useSettlementPreview(
  params: SettlementParams | null,
  enabled = true,
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: params
      ? queryKeys.enrollments.settlement(s, params)
      : ["enrollments", "settlement", "none"],
    queryFn: () => {
      if (!params) throw new Error("no params");
      return services.enrollments.previewSettlement(params);
    },
    enabled: enabled && params !== null && s.userId !== null,
  });
}

/** Everything a lifecycle change touches: lists, sections' counts, money. */
function useInvalidateLifecycle() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      [
        queryKeys.students.all,
        queryKeys.guardians.all,
        queryKeys.academic.all,
        queryKeys.enrollments.all,
        queryKeys.finance.all,
        queryKeys.audit.all,
        queryKeys.dashboard.all,
      ].map((queryKey) => qc.invalidateQueries({ queryKey })),
    );
}

export function useTransferStudent() {
  const invalidate = useInvalidateLifecycle();
  return useMutation({
    mutationFn: (v: {
      studentId: Id;
      academicYearId: Id;
      input: TransferStudentInput;
      key: Id;
    }) =>
      services.enrollments.transfer(v.studentId, v.academicYearId, v.input, v.key),
    onSuccess: () => invalidate(),
  });
}

export function useWithdrawStudent() {
  const invalidate = useInvalidateLifecycle();
  return useMutation({
    mutationFn: (v: {
      studentId: Id;
      academicYearId: Id;
      input: WithdrawStudentInput;
      key: Id;
    }) =>
      services.enrollments.withdraw(v.studentId, v.academicYearId, v.input, v.key),
    onSuccess: () => invalidate(),
  });
}

export function useReenrollStudent() {
  const invalidate = useInvalidateLifecycle();
  return useMutation({
    mutationFn: (v: { studentId: Id; input: ReenrollStudentInput; key: Id }) =>
      services.enrollments.reenroll(v.studentId, v.input, v.key),
    onSuccess: () => invalidate(),
  });
}
