import { useAppContext, toBranchFilter } from "@/stores/appContext";
import type { Id } from "@/shared/schemas";
import type { QueryScope } from "./keys";

/** The current user/branch/year as used in query keys and service calls. */
export function useQueryScope(): QueryScope {
  const userId = useAppContext((s) => s.currentUserId);
  const branch = useAppContext((s) => s.branch);
  const academicYearId = useAppContext((s) => s.academicYearId);
  return { userId, branchId: toBranchFilter(branch), academicYearId };
}

/** Context is ready for year-scoped lists. */
export const hasYear = (
  s: QueryScope,
): s is QueryScope & { userId: Id; academicYearId: Id } =>
  s.userId !== null && s.academicYearId !== null;

/** Narrow after `enabled` guarantees the year is set. */
export function yearOf(s: QueryScope): Id {
  if (s.academicYearId === null) throw new Error("academic year not selected");
  return s.academicYearId;
}
