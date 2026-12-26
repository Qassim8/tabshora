import { useGuardianPhoneCheck } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { normalizePhone } from "@/shared/phone";
import type { GuardianFormValues } from "./familyForm";

/**
 * Leaving step 1 needs the phone of a new guardian checked, and a decision
 * when it already belongs to someone (analysis §5.2).
 */
export function usePhoneGate(guardian: GuardianFormValues | null) {
  const isNew = guardian?.mode === "new";
  const phone = guardian?.phone.trim() ?? "";
  const typed = useDebouncedValue(phone, 300);
  const check = useGuardianPhoneCheck(
    typed,
    isNew && normalizePhone(typed) !== null,
  );
  return {
    settled: !isNew || (phone === typed && !check.isFetching),
    undecided:
      isNew && check.data?.exists === true && !guardian.confirmDuplicatePhone,
  };
}
