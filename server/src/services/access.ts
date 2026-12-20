/**
 * Permission checks for services. The rules are the shared ones
 * (src/shared/permissions.ts), not a server copy: `can` for one row,
 * `accessFilter` for lists (docs/server/03-auth-security.md §5).
 */
import { type Expression, type SqlBool, sql } from "kysely";
import { AppError, forbidden, moduleDisabled } from "@/shared/errors";
import { isModuleEnabled, moduleLabel, type ModuleKey } from "@/shared/modules";
import {
  accessFilter,
  can,
  isEmpty,
  type AccessFilter,
  type ScopeTarget,
} from "@/shared/permissions";
import type { PermissionAction, Resource } from "@/shared/schemas";
import type { Actor } from "./grants";

/** Throws forbidden unless the actor may do `action` on `resource` at `target`. */
export function requirePermission(
  actor: Actor,
  action: PermissionAction,
  resource: Resource,
  target?: ScopeTarget,
): void {
  if (!can(actor.grants, action, resource, target)) throw forbidden();
}

/**
 * For an object fetched by id: a row the user cannot see answers not_found,
 * not forbidden, so existence is not disclosed (02-api §4). Pass the scope of
 * the STORED row, never of the request.
 */
export function requireRow(
  actor: Actor,
  action: PermissionAction,
  resource: Resource,
  stored: ScopeTarget | undefined,
  what: string,
): void {
  if (!stored || !can(actor.grants, action, resource, stored))
    throw new AppError("not_found", `${what} غير موجود`);
}

/** The row filter of a list; forbidden when the user sees nothing at all. */
export function listAccess(
  actor: Actor,
  action: PermissionAction,
  resource: Resource,
): AccessFilter {
  const f = accessFilter(actor.grants, action, resource);
  if (isEmpty(f)) throw forbidden();
  return f;
}

/**
 * The filter as a SQL condition: `all`, or the row's branch / section / route
 * among the granted ids. Columns the table lacks are left out.
 */
export function scopeCondition(
  f: AccessFilter,
  columns: { branch?: string; section?: string; route?: string },
): Expression<SqlBool> {
  if (f.all) return sql<SqlBool>`true`;
  const parts: Expression<SqlBool>[] = [];
  const add = (col: string | undefined, ids: ReadonlySet<string>) => {
    if (col && ids.size > 0)
      parts.push(sql<SqlBool>`${sql.ref(col)} = any(${[...ids]}::uuid[])`);
  };
  add(columns.branch, f.branchIds);
  add(columns.section, f.sectionIds);
  add(columns.route, f.routeIds);
  return parts.length > 0 ? sql<SqlBool>`(${sql.join(parts, sql` or `)})` : sql<SqlBool>`false`;
}

/** Throws module_disabled unless the module is on (DEC-019); checked before the permission. */
export function requireModule(enabled: readonly ModuleKey[], key: ModuleKey): void {
  if (!isModuleEnabled(enabled, key)) throw moduleDisabled(moduleLabel(key));
}
