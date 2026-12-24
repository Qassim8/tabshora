import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  AddDiscountInput,
  ApplyPriceListInput,
  CancelChargeInput,
  CancelDiscountInput,
  CancelPaymentInput,
  CancelExpenseInput,
  CloseCashDayInput,
  CreateExpenseInput,
  ExpenseCategoryInput,
  IsoDate,
  ReopenCashDayInput,
  UpdateExpenseInput,
  ChangePayerInput,
  CopyPriceListInput,
  FeeItemPatch,
  CreatePaymentInput,
  DiscountPresetPatch,
  FinancePolicyPatch,
  MessageTemplatesPatch,
  RefundPaymentInput,
  DiscountSuggestionInput,
  Id,
  OpeningBalanceInput,
  SavePriceListInput,
  SaveScheduleInput,
  StudentFeesInput,
  FamilyFeesParams,
} from "@/shared/schemas";
import {
  services,
  type ClosingListParams,
  type ExpenseListParams,
  type JournalListParams,
  type FamilyListParams,
  type RegistrationFeesParams,
  type MovementListParams,
  type PaymentListParams,
} from "@/services";
import { queryKeys } from "./keys";
import { hasYear, useQueryScope, yearOf } from "./scope";

/** Money moved: balances, cash, standings, dashboard and audit all change. */
const invalidateMoney = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.finance.all }),
    qc.invalidateQueries({ queryKey: queryKeys.cash.all }),
    qc.invalidateQueries({ queryKey: queryKeys.students.all }),
    qc.invalidateQueries({ queryKey: queryKeys.guardians.all }),
    qc.invalidateQueries({ queryKey: queryKeys.enrollments.all }),
    qc.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
    qc.invalidateQueries({ queryKey: queryKeys.reports.all }),
    qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
    qc.invalidateQueries({ queryKey: queryKeys.school.all }),
  ]);

/** The student's share of the family account, for the selected year. */
export function useStudentAccount(studentId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.account(s, studentId ?? ""),
    queryFn: () =>
      services.finance.getStudentAccount(studentId ?? "", yearOf(s)),
    enabled: hasYear(s) && studentId !== null,
  });
}

export function useFamilies(
  params: Omit<FamilyListParams, "branchId" | "academicYearId">,
  opts: { enabled?: boolean } = {},
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.families(s, params),
    queryFn: () =>
      services.finance.listFamilies({
        ...params,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s) && (opts.enabled ?? true),
    placeholderData: keepPreviousData,
  });
}

/** How many families each status button shows, for the same search. */
export function useFamilyCounts(search: string) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.familyCounts(s, search),
    queryFn: () =>
      services.finance.countFamilies({
        search,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s),
    placeholderData: keepPreviousData,
  });
}

/** «تحصيل الشهر»: who is late or falls due this month (DEC-032). */
export function useMonthCollection() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.monthCollection(s),
    queryFn: () =>
      services.finance.monthCollection({
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s),
  });
}

/** Where an old /guardians/:id link leads (DEC-028). */
export function useFamilyOfGuardian(guardianId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.familyOfGuardian(s, guardianId ?? ""),
    queryFn: () => services.finance.familyOfGuardian(guardianId ?? ""),
    enabled: guardianId !== null,
  });
}

/** The fees step of a student being registered (nothing saved yet). */
export function useRegistrationFees(params: RegistrationFeesParams | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.registrationFees(
      s,
      params ?? {
        sectionId: "",
        payerGuardianId: null,
        birthDate: null,
      },
    ),
    queryFn: () =>
      services.finance.previewRegistrationFees({
        ...(params ?? {
          sectionId: "",
          payerGuardianId: null,
          birthDate: null,
        }),
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s) && params !== null && params.sectionId !== "",
  });
}

/** The fees step of a family being registered (nothing saved yet). */
export function useFamilyFeesDraft(params: FamilyFeesParams | null) {
  const s = useQueryScope();
  const p = params ?? { guardianId: null, children: [] };
  return useQuery({
    queryKey: queryKeys.finance.familyFees(s, p),
    queryFn: () =>
      services.finance.previewFamilyFees({ ...p, academicYearId: yearOf(s) }),
    enabled:
      hasYear(s) &&
      params !== null &&
      params.children.length > 0 &&
      params.children.every((c) => c.sectionId !== ""),
    // The preview follows what is typed: keep the last one on screen meanwhile.
    placeholderData: (prev) => prev,
  });
}

export function useFamily(id: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.family(s, id ?? ""),
    queryFn: () => services.finance.getFamily(id ?? "", yearOf(s)),
    enabled: hasYear(s) && id !== null,
  });
}

export function useStudentFeesDraft(studentId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.feesDraft(s, studentId ?? ""),
    queryFn: () =>
      services.finance.getStudentFeesDraft(studentId ?? "", yearOf(s)),
    enabled: hasYear(s) && studentId !== null,
  });
}

export function useDiscountPresets() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.presets(s),
    queryFn: () => services.finance.listDiscountPresets(),
    enabled: s.userId !== null,
  });
}

export function usePriceListApplyPreview(enabled = true) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.priceListApply(s),
    queryFn: () =>
      services.finance.previewPriceListApply({
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s) && enabled,
  });
}

const moneyMutation = <T, R>(fn: (input: T) => Promise<R>) =>
  function useMoneyMutation() {
    const qc = useQueryClient();
    return useMutation({
      mutationFn: fn,
      onSuccess: () => invalidateMoney(qc),
    });
  };

/** A change and the key its form made when it opened (`useFormKey`). */
type Keyed<T> = T & { key: Id };

export const useSetStudentFees = moneyMutation(
  ({ input, key }: Keyed<{ input: StudentFeesInput }>) =>
    services.finance.setStudentFees(input, key),
);
export const useAddDiscount = moneyMutation(
  ({ input, key }: Keyed<{ input: AddDiscountInput }>) =>
    services.finance.addDiscount(input, key),
);
export const useCancelDiscount = moneyMutation(
  ({ id, input, key }: Keyed<{ id: Id; input: CancelDiscountInput }>) =>
    services.finance.cancelDiscount(id, input, key),
);
export const useApplySuggestedDiscount = moneyMutation(
  ({ input, key }: Keyed<{ input: DiscountSuggestionInput }>) =>
    services.finance.applySuggestedDiscount(input, key),
);
export const useDismissSuggestedDiscount = moneyMutation(
  ({ input, key }: Keyed<{ input: DiscountSuggestionInput }>) =>
    services.finance.dismissSuggestedDiscount(input, key),
);
export const useCancelCharge = moneyMutation(
  ({ id, input, key }: Keyed<{ id: Id; input: CancelChargeInput }>) =>
    services.finance.cancelCharge(id, input, key),
);
export const useSaveSchedule = moneyMutation(
  ({ input, key }: Keyed<{ input: SaveScheduleInput }>) =>
    services.finance.saveSchedule(input, key),
);
export const useAddOpeningBalance = moneyMutation(
  ({ input, key }: Keyed<{ input: OpeningBalanceInput }>) =>
    services.finance.addOpeningBalance(input, key),
);
export const useChangePayer = moneyMutation(
  ({ studentId, input, key }: Keyed<{ studentId: Id; input: ChangePayerInput }>) =>
    services.finance.changePayer(studentId, input, key),
);
export const useApplyWithdrawalWaiver = moneyMutation(
  ({ enrollmentId, key }: Keyed<{ enrollmentId: Id }>) =>
    services.finance.applyWithdrawalWaiver(enrollmentId, key),
);
export const useApplyPriceList = moneyMutation(
  ({ input, key }: Keyed<{ input: ApplyPriceListInput }>) =>
    services.finance.applyPriceList(input, key),
);
export const useRecordReminder = moneyMutation(
  ({ familyAccountId, key }: Keyed<{ familyAccountId: Id }>) =>
    services.finance.recordReminder(familyAccountId, key),
);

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
export const useCreatePayment = moneyMutation((input: CreatePaymentInput) =>
  services.finance.createPayment(input),
);
export const useApprovePayment = moneyMutation(({ id, key }: Keyed<{ id: Id }>) =>
  services.finance.approvePayment(id, key),
);
export const useCancelPayment = moneyMutation(
  ({ id, input, key }: Keyed<{ id: Id; input: CancelPaymentInput }>) =>
    services.finance.cancelPayment(id, input, key),
);
export const useRefundPayment = moneyMutation(
  ({ id, input, key }: Keyed<{ id: Id; input: RefundPaymentInput }>) =>
    services.finance.refundPayment(id, input, key),
);

/** The «استلام دفعة» sheet's figures for a payer in the selected branch. */
export function usePaymentDraft(familyId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.paymentDraft(s, familyId ?? ""),
    queryFn: () =>
      services.finance.getPaymentDraft(
        familyId ?? "",
        yearOf(s),
        s.branchId ?? "",
      ),
    enabled: hasYear(s) && familyId !== null && s.branchId !== null,
  });
}

/** A saved receipt (its frozen copy), to show, print or send again. */
export function useReceipt(paymentId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.receipt(s, paymentId ?? ""),
    queryFn: () => services.finance.getReceipt(paymentId ?? ""),
    enabled: s.userId !== null && paymentId !== null,
  });
}

/** The public QR page: no session needed. */
export function useReceiptVerification(token: string) {
  return useQuery({
    queryKey: queryKeys.finance.verify(token),
    queryFn: () => services.publicReceipts.verify(token),
    retry: false,
  });
}

/* ---------- finance settings (owner) ---------- */

export function useFinanceSettings() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.settings(s),
    queryFn: () => services.financeSettings.get(),
    enabled: s.userId !== null,
  });
}

export function usePriceList(yearId: Id | null, branchId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.finance.priceList(s, yearId ?? "", branchId ?? ""),
    queryFn: () =>
      services.financeSettings.getPriceList(yearId ?? "", branchId ?? ""),
    enabled: s.userId !== null && yearId !== null && branchId !== null,
  });
}

export const useSavePriceList = moneyMutation((input: SavePriceListInput) =>
  services.financeSettings.savePriceList(input),
);
export const useCopyPriceList = moneyMutation((input: CopyPriceListInput) =>
  services.financeSettings.copyPriceList(input),
);
export const useSaveFeeItem = moneyMutation(
  ({ id, input }: { id: Id | null; input: FeeItemPatch }) =>
    services.financeSettings.saveFeeItem(id, input),
);
export const useArchiveFeeItem = moneyMutation((id: Id) =>
  services.financeSettings.archiveFeeItem(id),
);
export const useSaveDiscountPreset = moneyMutation(
  ({ id, input }: { id: Id | null; input: DiscountPresetPatch }) =>
    services.financeSettings.saveDiscountPreset(id, input),
);
export const useArchiveDiscountPreset = moneyMutation((id: Id) =>
  services.financeSettings.archiveDiscountPreset(id),
);
export const useUpdateFinancePolicy = moneyMutation(
  (patch: FinancePolicyPatch) => services.financeSettings.updatePolicy(patch),
);
export const useUpdateMessageTemplates = moneyMutation(
  (patch: MessageTemplatesPatch) =>
    services.financeSettings.updateMessageTemplates(patch),
);

/* ---------- cash ---------- */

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

/* ---------- accounting (DEC-048) ---------- */

/** «القيود اليومية»; null = nothing to fetch yet. */
export function useJournal(
  params: Omit<JournalListParams, "branchId"> | null,
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.cash.journal(s, params ?? {}),
    queryFn: () => services.cash.journal({ ...params, branchId: s.branchId }),
    enabled: s.userId !== null && params !== null,
    placeholderData: keepPreviousData,
  });
}

export function useAccountingOverview(
  range: { from: IsoDate; to: IsoDate } | null,
) {
  const s = useQueryScope();
  const params = range ?? { from: "", to: "" };
  return useQuery({
    queryKey: queryKeys.cash.accounting(s, params),
    queryFn: () =>
      services.cash.accountingOverview({ ...params, branchId: s.branchId }),
    enabled: s.userId !== null && range !== null,
    placeholderData: keepPreviousData,
  });
}

/* ---------- the cash day (DEC-030) ---------- */

/** Each visible cashbox today and the days still to close (home card). */
export function useCashOverview(opts: { enabled?: boolean } = {}) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.cash.overview(s),
    queryFn: () => services.cash.overview({ branchId: s.branchId }),
    enabled: s.userId !== null && (opts.enabled ?? true),
  });
}

/** One day of a cashbox (today when no date). */
export function useCashDay(cashboxId: Id | null, date: IsoDate | null = null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.cash.day(s, cashboxId ?? "", date),
    queryFn: () =>
      services.cash.getDay({
        cashboxId: cashboxId ?? "",
        date: date ?? undefined,
      }),
    enabled: s.userId !== null && cashboxId !== null,
    placeholderData: keepPreviousData,
  });
}

export function useCashClosings(params: ClosingListParams | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.cash.closings(s, params ?? { cashboxId: "" }),
    queryFn: () => services.cash.listClosings(params ?? { cashboxId: "" }),
    enabled: s.userId !== null && params !== null,
    placeholderData: keepPreviousData,
  });
}

export function useExpenseCategories() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.cash.categories(s),
    queryFn: () => services.cash.listExpenseCategories(),
    enabled: s.userId !== null,
  });
}

/** Cash moved or a day closed: the cash views, the dashboard and the log. */
const cashMutation = <T, R>(fn: (input: T) => Promise<R>) =>
  function useCashMutation() {
    const qc = useQueryClient();
    return useMutation({
      mutationFn: fn,
      onSuccess: () =>
        Promise.all([
          qc.invalidateQueries({ queryKey: queryKeys.cash.all }),
          qc.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
          qc.invalidateQueries({ queryKey: queryKeys.reports.all }),
          qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
        ]),
    });
  };

export const useCreateExpense = cashMutation(
  ({ input, key }: Keyed<{ input: CreateExpenseInput }>) =>
    services.cash.createExpense(input, key),
);
export const useUpdateExpense = cashMutation(
  ({ id, input, key }: Keyed<{ id: Id; input: UpdateExpenseInput }>) =>
    services.cash.updateExpense(id, input, key),
);
export const useCancelExpense = cashMutation(
  ({ id, input, key }: Keyed<{ id: Id; input: CancelExpenseInput }>) =>
    services.cash.cancelExpense(id, input, key),
);
export const useCloseCashDay = cashMutation(
  ({ input, key }: Keyed<{ input: CloseCashDayInput }>) =>
    services.cash.closeDay(input, key),
);
export const useReopenCashDay = cashMutation(
  ({ id, input, key }: Keyed<{ id: Id; input: ReopenCashDayInput }>) =>
    services.cash.reopenDay(id, input, key),
);
export const useCreateExpenseCategory = cashMutation(
  (input: ExpenseCategoryInput) => services.cash.createExpenseCategory(input),
);
export const useSetExpenseCategoryActive = cashMutation(
  ({ id, active }: { id: Id; active: boolean }) =>
    services.cash.setExpenseCategoryActive(id, active),
);
export const useDeleteExpenseCategory = cashMutation((id: Id) =>
  services.cash.deleteExpenseCategory(id),
);
