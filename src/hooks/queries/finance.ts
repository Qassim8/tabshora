import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  CancelChargeInput,
  CancelPaymentInput,
  CreateChargeAdjustmentInput,
  CreatePaymentInput,
  Id,
} from "@/shared/schemas";
import {
  services,
  type ExpenseListParams,
  type MovementListParams,
  type PaymentListParams,
} from "@/services";
import { queryKeys } from "./keys";
import { useQueryScope } from "./scope";

/** Money moved: balances, cash, standings, dashboard and audit all change. */
const invalidateMoney = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.finance.all }),
    qc.invalidateQueries({ queryKey: queryKeys.cash.all }),
    qc.invalidateQueries({ queryKey: queryKeys.students.lists() }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
    qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
  ]);

export function useStudentAccount(studentId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.account(s, studentId ?? ""),
    queryFn: () => services.finance.getStudentAccount(studentId ?? ""),
    enabled: s.userId !== null && studentId !== null,
  });
}

export function usePayments(params: Omit<PaymentListParams, "branchId"> = {}) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.payments(s, params),
    queryFn: () =>
      services.finance.listPayments({ ...params, branchId: s.branchId }),
    enabled: s.userId !== null,
    placeholderData: keepPreviousData,
  });
}

/**
 * The caller generates `idempotencyKey` once per form submission, so a
 * retried or double-submitted request returns the same receipt.
 */
export function useCreatePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePaymentInput) =>
      services.finance.createPayment(input),
    onSuccess: () => invalidateMoney(qc),
  });
}

export function useApprovePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: Id) => services.finance.approvePayment(id),
    onSuccess: () => invalidateMoney(qc),
  });
}

export function useCancelPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input: CancelPaymentInput }) =>
      services.finance.cancelPayment(id, input),
    onSuccess: () => invalidateMoney(qc),
  });
}

export function useAddChargeAdjustment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateChargeAdjustmentInput) =>
      services.finance.addChargeAdjustment(input),
    onSuccess: () => invalidateMoney(qc),
  });
}

export function useCancelCharge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: Id; input: CancelChargeInput }) =>
      services.finance.cancelCharge(id, input),
    onSuccess: () => invalidateMoney(qc),
  });
}

export function useCashboxes() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.cash.cashboxes(s),
    queryFn: () => services.cash.listCashboxes({ branchId: s.branchId }),
    enabled: s.userId !== null,
  });
}

export function useCashMovements(params: MovementListParams) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.cash.movements(s, params),
    queryFn: () => services.cash.listMovements(params),
    enabled: s.userId !== null,
    placeholderData: keepPreviousData,
  });
}

export function useExpenses(params: Omit<ExpenseListParams, "branchId"> = {}) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.cash.expenses(s, params),
    queryFn: () =>
      services.cash.listExpenses({ ...params, branchId: s.branchId }),
    enabled: s.userId !== null,
    placeholderData: keepPreviousData,
  });
}
