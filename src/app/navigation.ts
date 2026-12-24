import type { LucideIcon } from "lucide-react";
import { isModuleEnabled, type ModuleKey } from "@/shared/modules";
import { can } from "@/shared/permissions";
import type { Grant } from "@/shared/schemas";
import {
  appRoutes,
  navGroups,
  type AppRoute,
  type NavChild,
  type NavGroupId,
} from "./routes";

/** Planned pages exist only in development builds. */
export const showPlanned: boolean = import.meta.env.DEV;

/** Routes registered in the router for this build. */
export const activeRoutes = (
  routes: readonly AppRoute[] = appRoutes,
  includePlanned = showPlanned,
): AppRoute[] => routes.filter((r) => r.status === "ready" || includePlanned);

/** The module that owns a route (core when not stated). */
export const moduleOf = (route: AppRoute): ModuleKey => route.module ?? "core";

/** Modules given = the set switched on; undefined = not filtering. */
export type ModuleSet = readonly ModuleKey[] | ReadonlySet<ModuleKey>;

export const routeEnabled = (route: AppRoute, modules?: ModuleSet): boolean =>
  modules === undefined || isModuleEnabled(modules, moduleOf(route));

/** Allowed anywhere in the user's scope (branch-level detail is the services' job). */
export const canOpen = (route: AppRoute, grants: readonly Grant[]): boolean =>
  route.permission === null ||
  can(grants, route.permission.action, route.permission.resource);

const openChildren = (
  route: AppRoute,
  grants: readonly Grant[],
  modules?: ModuleSet,
): NavChild[] =>
  (route.children ?? []).filter(
    (c) =>
      (modules === undefined || isModuleEnabled(modules, c.module ?? "core")) &&
      (c.permission === undefined ||
        can(grants, c.permission.action, c.permission.resource)),
  );

/**
 * The links under a sidebar item for this user; empty when fewer than two,
 * since a group of one is just the item itself.
 */
export function navChildren(
  route: AppRoute,
  grants: readonly Grant[],
  modules?: ModuleSet,
): NavChild[] {
  const open = openChildren(route, grants, modules);
  return open.length > 1 ? open : [];
}

/**
 * What an item without a group of links says and opens: itself, or the one
 * view of it this user may open when that is not the page's first (whoever
 * records expenses only sees «المصروفات», not «المحاسبة»).
 */
export function navItem(
  route: AppRoute,
  grants: readonly Grant[],
  modules?: ModuleSet,
): { title: string; icon: LucideIcon; to: string } {
  const [only, ...rest] = openChildren(route, grants, modules);
  return only?.tab !== undefined && rest.length === 0
    ? { title: only.title, icon: only.icon, to: `${route.path}?tab=${only.tab}` }
    : { title: route.title, icon: route.icon, to: route.path };
}

/**
 * Which child is the current page: the one of the `?tab=`, else the plain
 * one (also on the item's own detail pages); null elsewhere.
 */
export function activeChildId(
  route: AppRoute,
  children: readonly NavChild[],
  location: { pathname: string; search: string },
): string | null {
  const own = location.pathname === route.path;
  if (!own && !location.pathname.startsWith(`${route.path}/`)) return null;
  const tab = own ? new URLSearchParams(location.search).get("tab") : null;
  const match =
    children.find((c) => c.tab !== undefined && c.tab === tab) ??
    children.find((c) => c.tab === undefined);
  return match?.id ?? null;
}

export type NavSection = {
  id: NavGroupId;
  label: string;
  items: AppRoute[];
};

/** A block of the sidebar: a labelled group, or plain links (label null). */
export type NavBlock = {
  id: string;
  label: string | null;
  items: AppRoute[];
};

/** At most this many links: one plain list, no group titles (DEC-028). */
export const FLAT_NAV_MAX = 6;

/**
 * Sidebar blocks: few links → one plain list; otherwise single-link groups
 * run together as plain links and only groups of several keep a title.
 */
export function navBlocks(sections: readonly NavSection[]): NavBlock[] {
  const total = sections.reduce((n, s) => n + s.items.length, 0);
  if (total <= FLAT_NAV_MAX)
    return [
      { id: "main", label: null, items: sections.flatMap((s) => s.items) },
    ];
  const blocks: NavBlock[] = [];
  for (const s of sections) {
    const last = blocks.at(-1);
    if (s.items.length > 1) blocks.push({ ...s });
    else if (last && last.label === null) last.items.push(...s.items);
    else blocks.push({ id: s.id, label: null, items: [...s.items] });
  }
  return blocks;
}

/**
 * Sidebar sections for this user: items they may open, empty groups
 * dropped. Planned pages stay out of the menu unless asked for (they open
 * by address in development) so each role sees only what it uses.
 */
export function navSections(
  grants: readonly Grant[],
  options: {
    includePlanned?: boolean;
    routes?: readonly AppRoute[];
    /** Switched-on modules; routes of other modules are dropped. */
    modules?: ModuleSet;
    /** The school has one active branch: branch-only pages leave the menu. */
    singleBranch?: boolean;
    /**
     * The sidebar: when the menu would pass the flat limit, `foldable` pages
     * leave it if that brings it back within the limit.
     */
    folded?: boolean;
  } = {},
): NavSection[] {
  const {
    includePlanned = false,
    routes = appRoutes,
    modules,
    singleBranch = false,
    folded = false,
  } = options;
  const visible = activeRoutes(routes, includePlanned).filter(
    (r) =>
      r.inNav !== false &&
      !(singleBranch && r.multiBranchOnly) &&
      routeEnabled(r, modules) &&
      canOpen(r, grants) &&
      (r.navPermission === undefined ||
        can(grants, r.navPermission.action, r.navPermission.resource)),
  );
  const build = (routes: readonly AppRoute[]): NavSection[] =>
    navGroups
      .map((g) => ({
        id: g.id,
        label: g.label,
        items: routes.filter((r) => r.group === g.id),
      }))
      .filter((s) => s.items.length > 0);
  const all = build(visible);
  if (!folded || visible.length <= FLAT_NAV_MAX) return all;
  const slim = visible.filter((r) => !r.foldable);
  return slim.length <= FLAT_NAV_MAX ? build(slim) : all;
}
