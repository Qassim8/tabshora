import { useBranches, useSchoolSettings } from "@/hooks/queries";
import { useQueryScope } from "@/hooks/queries/scope";
import type { CountryCode } from "@/shared/schemas";

/** Country whose rules apply to residence permits: branch, else school. */
export function useResidenceCountry(branchId?: string | null): CountryCode {
  const scope = useQueryScope();
  const settings = useSchoolSettings().data;
  const branches = useBranches().data;
  const id = branchId === undefined ? scope.branchId : branchId;
  return branches?.find((b) => b.id === id)?.country ?? settings?.country ?? "SA";
}
