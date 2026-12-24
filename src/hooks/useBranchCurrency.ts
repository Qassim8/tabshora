import { useBranches, useSchoolSettings } from "@/hooks/queries";
import type { CurrencyCode, Id } from "@/shared/schemas";

/** The currency a branch works in: its own, else the school's («» while loading). */
export function useBranchCurrency(): (branchId: Id) => CurrencyCode {
  const branches = useBranches();
  const school = useSchoolSettings();
  return (branchId) =>
    branches.data?.find((b) => b.id === branchId)?.operatingCurrency ??
    school.data?.referenceCurrency ??
    "";
}
