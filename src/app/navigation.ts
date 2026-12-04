import { can } from "@/shared/permissions";
import type { Grant } from "@/shared/schemas";
import { appRoutes, navGroups, type AppRoute, type NavGroupId } from "./routes";

/** Planned pages exist only in development builds. */
export const showPlanned: boolean = import.meta.env.DEV;

/** Routes registered in the router for this build. */
export const activeRoutes = (
  routes: readonly AppRoute[] = appRoutes,
  includePlanned = showPlanned,
): AppRoute[] => routes.filter((r) => r.status === "ready" || includePlanned);

/** Allowed anywhere in the user's scope (branch-level detail is the services' job). */
export const canOpen = (route: AppRoute, grants: readonly Grant[]): boolean =>
  route.permission === null ||
  can(grants, route.permission.action, route.permission.resource);

export type NavSection = {
  id: NavGroupId;
  label: string;
  items: AppRoute[];
};

/**
 * Sidebar sections for this user: items they may open, planned ones only
 * when allowed, empty groups dropped.
 */
export function navSections(
  grants: readonly Grant[],
  options: { includePlanned?: boolean; routes?: readonly AppRoute[] } = {},
): NavSection[] {
  const { includePlanned = showPlanned, routes = appRoutes } = options;
  const visible = activeRoutes(routes, includePlanned).filter(
    (r) => r.inNav !== false && canOpen(r, grants),
  );
  return navGroups
    .map((g) => ({
      id: g.id,
      label: g.label,
      items: visible.filter((r) => r.group === g.id),
    }))
    .filter((s) => s.items.length > 0);
}
