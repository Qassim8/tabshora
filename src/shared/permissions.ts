/**
 * Permission evaluation shared by the services (the future server) and the UI.
 * Hiding something in the UI is a convenience; services enforce the same rules.
 */
import type {
  Grant,
  Id,
  Permission,
  PermissionAction,
  Resource,
  Role,
  UserRole,
} from "./schemas";

/** Flatten a user's role assignments into (resource, action, scope) grants. */
export function grantsFor(
  userId: Id,
  userRoles: readonly UserRole[],
  roles: readonly Role[],
  permissions: readonly Permission[],
): Grant[] {
  const roleIds = new Set(roles.map((r) => r.id));
  const grants: Grant[] = [];
  for (const ur of userRoles) {
    if (ur.userId !== userId || !roleIds.has(ur.roleId)) continue;
    for (const p of permissions) {
      if (p.roleId !== ur.roleId) continue;
      grants.push({
        resource: p.resource,
        action: p.action,
        scopeType: ur.scopeType,
        scopeId: ur.scopeId,
      });
    }
  }
  return grants;
}

/** Where an action is being performed. Omitted = "anywhere at all?". */
export type ScopeTarget = {
  branchId?: Id | null;
  sectionId?: Id | null;
  routeId?: Id | null;
};

export function can(
  grants: readonly Grant[],
  action: PermissionAction,
  resource: Resource,
  target?: ScopeTarget,
): boolean {
  return grants.some((g) => {
    if (g.resource !== resource || g.action !== action) return false;
    if (!target) return true;
    switch (g.scopeType) {
      case "school":
        return true;
      case "branch":
        return target.branchId != null && g.scopeId === target.branchId;
      case "section":
        return target.sectionId != null && g.scopeId === target.sectionId;
      case "route":
        return target.routeId != null && g.scopeId === target.routeId;
    }
  });
}

/** What rows a user may see for (action, resource): used to filter lists. */
export type AccessFilter = {
  all: boolean;
  branchIds: ReadonlySet<Id>;
  sectionIds: ReadonlySet<Id>;
  routeIds: ReadonlySet<Id>;
};

export function accessFilter(
  grants: readonly Grant[],
  action: PermissionAction,
  resource: Resource,
): AccessFilter {
  const branchIds = new Set<Id>();
  const sectionIds = new Set<Id>();
  const routeIds = new Set<Id>();
  let all = false;
  for (const g of grants) {
    if (g.resource !== resource || g.action !== action) continue;
    if (g.scopeType === "school") all = true;
    else if (g.scopeId === null) continue;
    else if (g.scopeType === "branch") branchIds.add(g.scopeId);
    else if (g.scopeType === "section") sectionIds.add(g.scopeId);
    else routeIds.add(g.scopeId);
  }
  return { all, branchIds, sectionIds, routeIds };
}

export const allows = (f: AccessFilter, row: ScopeTarget): boolean =>
  f.all ||
  (row.branchId != null && f.branchIds.has(row.branchId)) ||
  (row.sectionId != null && f.sectionIds.has(row.sectionId)) ||
  (row.routeId != null && f.routeIds.has(row.routeId));

export const isEmpty = (f: AccessFilter): boolean =>
  !f.all &&
  f.branchIds.size === 0 &&
  f.sectionIds.size === 0 &&
  f.routeIds.size === 0;

/** True if the user can see every branch ("كل الفروع" option). */
export const hasSchoolScope = (grants: readonly Grant[]): boolean =>
  grants.some((g) => g.scopeType === "school");
