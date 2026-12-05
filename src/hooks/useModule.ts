import { useMemo } from "react";
import { useSchoolSettings } from "@/hooks/queries";
import { isModuleEnabled, type ModuleKey } from "@/shared/modules";

/**
 * The product modules switched on (DEC-019). Until the settings arrive only
 * the core is assumed, so nothing optional flashes on screen.
 */
export function useEnabledModules(): {
  ready: boolean;
  enabled: readonly ModuleKey[];
} {
  const settings = useSchoolSettings();
  const list = settings.data?.enabledModules;
  return useMemo(
    () => ({ ready: list !== undefined, enabled: list ?? ["core"] }),
    [list],
  );
}

export function useModule(key: ModuleKey): boolean {
  return isModuleEnabled(useEnabledModules().enabled, key);
}
