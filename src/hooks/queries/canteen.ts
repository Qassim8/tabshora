import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { services, type CanteenReportParams } from "@/services";
import type {
  CancelCanteenInput,
  CreateCanteenPurchaseInput,
  CreateCanteenRevenueInput,
  Id,
  IsoDate,
  UpdateCanteenPurchaseInput,
  UpdateCanteenRevenueInput,
} from "@/shared/schemas";
import { queryKeys } from "./keys";
import { useQueryScope } from "./scope";

/** The canteen's week holding `date` (null = this week). */
export function useCanteenWeek(date: IsoDate | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.canteen.week(s, date),
    queryFn: () =>
      services.canteen.week({
        branchId: s.branchId,
        ...(date ? { date } : {}),
      }),
    enabled: s.userId !== null,
  });
}

/** What the canteen came to in a period. */
export function useCanteenSummary(range: { from: IsoDate; to: IsoDate }) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.canteen.summary(s, range),
    queryFn: () => services.canteen.summary({ branchId: s.branchId, ...range }),
    enabled: s.userId !== null,
    placeholderData: keepPreviousData,
  });
}

/** «تقرير المقصف» of a period, by day or by month. */
export function useCanteenReport(p: Omit<CanteenReportParams, "branchId">) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.canteen.report(s, p),
    queryFn: () => services.canteen.report({ branchId: s.branchId, ...p }),
    enabled: s.userId !== null,
    placeholderData: keepPreviousData,
  });
}

/** Only the canteen's own figures and the log change (DEC-049). */
const canteenMutation = <T, R>(fn: (input: T) => Promise<R>) =>
  function useCanteenMutation() {
    const qc = useQueryClient();
    return useMutation({
      mutationFn: fn,
      onSuccess: () =>
        Promise.all([
          qc.invalidateQueries({ queryKey: queryKeys.canteen.all }),
          qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
        ]),
    });
  };

type Edit<T> = { id: Id; input: T; key: Id };

export const useCreateCanteenRevenue = canteenMutation(
  ({ input, key }: { input: CreateCanteenRevenueInput; key: Id }) =>
    services.canteen.createRevenue(input, key),
);
export const useUpdateCanteenRevenue = canteenMutation(
  ({ id, input, key }: Edit<UpdateCanteenRevenueInput>) =>
    services.canteen.updateRevenue(id, input, key),
);
export const useCreateCanteenPurchase = canteenMutation(
  ({ input, key }: { input: CreateCanteenPurchaseInput; key: Id }) =>
    services.canteen.createPurchase(input, key),
);
export const useUpdateCanteenPurchase = canteenMutation(
  ({ id, input, key }: Edit<UpdateCanteenPurchaseInput>) =>
    services.canteen.updatePurchase(id, input, key),
);
/** Cancels a day's revenue or an invoice, with its reason. */
export const useCancelCanteen = canteenMutation(
  ({
    kind,
    id,
    input,
    key,
  }: Edit<CancelCanteenInput> & { kind: "revenue" | "purchase" }): Promise<unknown> =>
    kind === "revenue"
      ? services.canteen.cancelRevenue(id, input, key)
      : services.canteen.cancelPurchase(id, input, key),
);
