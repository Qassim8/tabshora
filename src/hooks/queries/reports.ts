import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { services, type OversightParams, type ReportParams } from "@/services";
import { queryKeys } from "./keys";
import { useQueryScope } from "./scope";

type Range = Pick<ReportParams, "from" | "to">;

const ready = (s: { userId: string | null }, r: Range | null) =>
  s.userId !== null && r !== null && r.from !== "" && r.to !== "";

/** Collected against due, expenses and the cash-basis net of a period. */
export function usePeriodReport(range: Range | null, enabled = true) {
  const s = useQueryScope();
  const params = range && { branchId: s.branchId, ...range };
  return useQuery({
    queryKey: queryKeys.reports.period(s, params ?? { branchId: null, from: "", to: "" }),
    queryFn: () => services.reports.periodReport(params as ReportParams),
    enabled: enabled && ready(s, range),
    placeholderData: keepPreviousData,
  });
}

export function useDiscountReport(
  range: Range | null,
  userId: string | null,
  enabled = true,
) {
  const s = useQueryScope();
  const params = range && { branchId: s.branchId, userId, ...range };
  return useQuery({
    queryKey: queryKeys.reports.discounts(
      s,
      params ?? { branchId: null, userId: null, from: "", to: "" },
    ),
    queryFn: () => services.reports.discounts(params as OversightParams),
    enabled: enabled && ready(s, range),
    placeholderData: keepPreviousData,
  });
}

export function useOversightReport(
  range: Range | null,
  userId: string | null,
  enabled = true,
) {
  const s = useQueryScope();
  const params = range && { branchId: s.branchId, userId, ...range };
  return useQuery({
    queryKey: queryKeys.reports.oversight(
      s,
      params ?? { branchId: null, userId: null, from: "", to: "" },
    ),
    queryFn: () => services.reports.oversight(params as OversightParams),
    enabled: enabled && ready(s, range),
    placeholderData: keepPreviousData,
  });
}

/** The owner's / branch manager's home. */
export function useOwnerHome(enabled = true) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.reports.ownerHome(s),
    queryFn: () => services.reports.ownerHome({ branchId: s.branchId }),
    enabled: enabled && s.userId !== null,
  });
}
