import { useQuery } from "@tanstack/react-query";
import { services } from "@/services";
import { queryKeys } from "./keys";
import { hasYear, useQueryScope, yearOf } from "./scope";

/** Collected, due, late, spent and the net of the branches in view. */
export function useMoneyDashboard() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.dashboard.money(s),
    queryFn: () => services.dashboard.money({ branchId: s.branchId }),
    enabled: s.userId !== null,
  });
}

/** How many students, by grade and by month of the year. */
export function useStudentsDashboard() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.dashboard.students(s),
    queryFn: () =>
      services.dashboard.students({
        branchId: s.branchId,
        academicYearId: yearOf(s),
      }),
    enabled: hasYear(s),
  });
}

/** The last operations the user may watch. */
export function useActivity() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.dashboard.activity(s),
    queryFn: () => services.dashboard.activity({ branchId: s.branchId }),
    enabled: s.userId !== null,
  });
}
