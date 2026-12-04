import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { Id, IsoDate, SaveAttendanceInput } from "@/shared/schemas";
import {
  services,
  type AuditListParams,
  type EmployeeListParams,
} from "@/services";
import { queryKeys } from "./keys";
import { hasYear, useQueryScope, yearOf } from "./scope";

/* ---------- attendance ---------- */

export function useAttendanceSheet(sectionId: Id | null, date: IsoDate) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.attendance.sheet(s, sectionId ?? "", date),
    queryFn: () => services.attendance.getSheet(sectionId ?? "", date),
    enabled: s.userId !== null && sectionId !== null,
  });
}

export function useSaveAttendance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveAttendanceInput) => services.attendance.save(input),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.attendance.all }),
        qc.invalidateQueries({ queryKey: queryKeys.students.lists() }),
        qc.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });
}

/* ---------- transport ---------- */

export function useTransportRoutes() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.transport.routes(s),
    queryFn: () => services.transport.listRoutes({ branchId: s.branchId }),
    enabled: s.userId !== null,
  });
}

export function useRouteSubscriptions(routeId: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.transport.subscriptions(s, routeId ?? ""),
    queryFn: () => services.transport.listSubscriptions(routeId ?? ""),
    enabled: s.userId !== null && routeId !== null,
  });
}

/* ---------- employees ---------- */

export function useEmployees(
  params: Omit<EmployeeListParams, "branchId" | "academicYearId"> = {},
) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.employees.list(s, params),
    queryFn: () =>
      services.employees.list({
        ...params,
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s),
    placeholderData: keepPreviousData,
  });
}

export function useEmployee(id: Id | null) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.employees.detail(s, id ?? ""),
    queryFn: () => services.employees.get(id ?? "", yearOf(s)),
    enabled: hasYear(s) && id !== null,
  });
}

/* ---------- audit & dashboard ---------- */

export function useAuditLog(params: Omit<AuditListParams, "branchId"> = {}) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.audit.list(s, params),
    queryFn: () => services.audit.list({ ...params, branchId: s.branchId }),
    enabled: s.userId !== null,
    placeholderData: keepPreviousData,
  });
}

export function useDashboard() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.dashboard.summary(s),
    queryFn: () =>
      services.dashboard.summary({
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s),
  });
}
