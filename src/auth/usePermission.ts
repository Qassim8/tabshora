import type { Grant, PermissionAction, Resource } from "@/shared/schemas";
import { can, type ScopeTarget } from "@/shared/permissions";
import { useMe } from "@/hooks/queries";

const NONE: Grant[] = [];

export function useGrants(): Grant[] {
  return useMe().data?.grants ?? NONE;
}

/**
 * UI convenience only (hide/disable). Services enforce the same rule, so a
 * hidden button is never the only protection.
 * Omit `scope` to ask "anywhere at all?".
 */
export function usePermission(
  action: PermissionAction,
  resource: Resource,
  scope?: ScopeTarget,
): boolean {
  return can(useGrants(), action, resource, scope);
}
