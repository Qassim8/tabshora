import { usePermission } from "@/auth/usePermission";
import { useModule } from "@/hooks/useModule";
import type { ModuleKey } from "@/shared/modules";
import type { Resource } from "@/shared/schemas";

/** Whether this home may ask for a block: its module is on and it is allowed. */
export function useSees(resource: Resource, module: ModuleKey): boolean {
  const on = useModule(module);
  const may = usePermission("view", resource);
  return on && may;
}
