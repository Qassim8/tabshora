import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { services, type SectionListParams } from "@/services";
import { queryKeys } from "./keys";
import { hasYear, useQueryScope, yearOf } from "./scope";

type Scoped<T> = Omit<T, "branchId" | "academicYearId">;

/* ---------- session ---------- */

export function useMe() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.session.me(s.userId),
    queryFn: () => services.session.me(),
    enabled: s.userId !== null,
    staleTime: 5 * 60_000,
  });
}

export function useDemoUsers(enabled = true) {
  return useQuery({
    queryKey: queryKeys.session.demoUsers(),
    queryFn: () => services.session.listDemoUsers(),
    enabled,
    staleTime: Infinity,
  });
}

/* ---------- school ---------- */

export function useSchoolSettings() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.school.settings(s),
    queryFn: () => services.school.getSettings(),
    enabled: s.userId !== null,
    staleTime: 10 * 60_000,
  });
}

export function useCurrencies() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.school.currencies(s),
    queryFn: () => services.school.listCurrencies(),
    enabled: s.userId !== null,
    staleTime: 10 * 60_000,
  });
}

export function useBranches() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.school.branches(s),
    queryFn: () => services.school.listBranches(),
    enabled: s.userId !== null,
    staleTime: 10 * 60_000,
  });
}

export function useExchangeRates() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.school.exchangeRates(s),
    queryFn: () => services.school.listExchangeRates(),
    enabled: s.userId !== null,
  });
}

/* ---------- academic ---------- */

export function useAcademicYears() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.academic.years(s),
    queryFn: () => services.academic.listYears(),
    enabled: s.userId !== null,
    staleTime: 10 * 60_000,
  });
}

export function useStages() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.academic.stages(s),
    queryFn: () => services.academic.listStages(),
    enabled: s.userId !== null,
    staleTime: 10 * 60_000,
  });
}

export function useGrades() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.academic.grades(s),
    queryFn: () => services.academic.listGrades(),
    enabled: s.userId !== null,
    staleTime: 10 * 60_000,
  });
}

export function useSections(params: Scoped<SectionListParams> = {}) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.academic.sections(s, params),
    queryFn: () =>
      services.academic.listSections({
        ...params,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s),
    placeholderData: keepPreviousData,
  });
}
