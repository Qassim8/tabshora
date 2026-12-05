import { useBranches, useSchoolSettings } from "@/hooks/queries";
import { useQueryScope } from "@/hooks/queries/scope";
import { effectiveTimezone, today } from "@/shared/dates";
import { DEFAULT_TIMEZONE, type IsoDate } from "@/shared/schemas";

/**
 * "Today" in the selected branch's zone, or the school's when "all"
 * branches are selected (DEC-011). Never the browser's own date.
 */
export function useToday(forBranchId?: string | null): IsoDate {
  const scope = useQueryScope();
  // An explicit branch (e.g. where an enrollment lives) wins over the context.
  const branchId = forBranchId ?? scope.branchId;
  const settings = useSchoolSettings().data;
  const branch = useBranches().data?.find((b) => b.id === branchId);
  const school = settings ?? { timezone: DEFAULT_TIMEZONE };
  return today(effectiveTimezone(school, branch));
}
