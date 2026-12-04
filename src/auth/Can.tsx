import type { ReactNode } from "react";
import type { PermissionAction, Resource } from "@/shared/schemas";
import type { ScopeTarget } from "@/shared/permissions";
import { usePermission } from "./usePermission";

type CanProps = {
  action: PermissionAction;
  resource: Resource;
  scope?: ScopeTarget;
  /** Rendered when not allowed (default: nothing). */
  fallback?: ReactNode;
  children: ReactNode;
};

export function Can({
  action,
  resource,
  scope,
  fallback = null,
  children,
}: CanProps) {
  return usePermission(action, resource, scope) ? children : fallback;
}
