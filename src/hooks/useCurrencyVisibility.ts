import { useBranches, useQueryScope, useSchoolSettings } from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { visibleCurrency } from "@/shared/modules";

/**
 * With the multi-currency module off only the branch's own currency is
 * shown (the school's reference currency on "all branches"); the data and
 * the arithmetic do not change.
 */
export function useCurrencyVisibility(): {
  multi: boolean;
  isVisible: (currency: string) => boolean;
} {
  const multi = useModule("multi_currency");
  const scope = useQueryScope();
  const branches = useBranches();
  const school = useSchoolSettings();
  const reference = school.data?.referenceCurrency ?? null;
  const branch = branches.data?.find((b) => b.id === scope.branchId);
  const only = branch?.operatingCurrency ?? reference;
  return { multi, isVisible: (c) => visibleCurrency(multi, only, c) };
}
