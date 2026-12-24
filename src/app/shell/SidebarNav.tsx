import type { ReactElement } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { ChevronDownIcon, type LucideIcon } from "lucide-react";
import { Collapsible } from "radix-ui";
import { useGrants } from "@/auth/usePermission";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useEnabledModules } from "@/hooks/useModule";
import { useBranchMode } from "@/hooks/useBranchMode";
import { useUiStore } from "@/stores/ui";
import {
  activeChildId,
  navBlocks,
  navChildren,
  navItem,
  navSections,
} from "../navigation";
import type { AppRoute, NavChild } from "../routes";

type SidebarNavProps = {
  /** Icons only (desktop collapsed). */
  collapsed?: boolean;
  /** Called after following a link (closes the mobile sheet). */
  onNavigate?: () => void;
};

const rowClass = (active: boolean, collapsed: boolean) =>
  cn(
    "relative flex h-11 items-center gap-3 rounded-md px-3 text-body text-sidebar-foreground/80 transition-colors sm:h-9",
    "hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
    "focus-visible:ring-sidebar-ring/50 focus-visible:ring-[3px] focus-visible:outline-none",
    active &&
      "bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full before:bg-primary",
    collapsed && "justify-center px-0",
  );

/** Grouped links the current user may open (§15). */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { enabled } = useEnabledModules();
  const { single } = useBranchMode();
  const grants = useGrants();
  const location = useLocation();
  const sections = navBlocks(
    navSections(grants, {
      modules: enabled,
      singleBranch: single,
      folded: true,
    }),
  );

  /** A link under an item (or in its place when the sidebar is icons only). */
  const childLink = (
    route: AppRoute,
    child: NavChild,
    active: boolean,
  ) => {
    const link = (
      <Link
        to={child.tab ? `${route.path}?tab=${child.tab}` : route.path}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(rowClass(active, collapsed), !collapsed && "ps-10")}
      >
        {collapsed ? (
          <>
            <child.icon aria-hidden className="size-4 shrink-0" />
            <span className="sr-only">{child.title}</span>
          </>
        ) : (
          <span className="truncate">{child.title}</span>
        )}
      </Link>
    );
    return (
      <li key={child.id}>
        {collapsed ? <Hint text={child.title}>{link}</Hint> : link}
      </li>
    );
  };

  return (
    <nav aria-label="القائمة الرئيسية" className="grid gap-5 py-4">
      {sections.map((section) => (
        <div key={section.id} className="grid gap-1">
          {section.label !== null &&
            (collapsed ? (
              <div aria-hidden className="mx-4 mb-1 h-px bg-sidebar-border" />
            ) : (
              <h2 className="px-5 pb-1 text-caption font-medium text-muted-foreground">
                {section.label}
              </h2>
            ))}
          <ul
            className="grid gap-0.5 px-2"
            aria-label={section.label ?? undefined}
          >
            {section.items.map((item) => {
              const children = navChildren(item, grants, enabled);
              if (children.length > 0) {
                const current = activeChildId(item, children, location);
                const links = children.map((c) =>
                  childLink(item, c, c.id === current),
                );
                // Icons only: no room to fold, each view is its own icon.
                return collapsed ? (
                  links
                ) : (
                  <NavFold
                    key={item.id}
                    id={item.id}
                    title={item.title}
                    icon={item.icon}
                    holdsCurrent={current !== null}
                  >
                    {links}
                  </NavFold>
                );
              }
              const { title, icon: Icon, to } = navItem(item, grants, enabled);
              const planned = item.status === "planned";
              const link = (
                <NavLink
                  to={to}
                  end={item.path === "/"}
                  onClick={onNavigate}
                  className={({ isActive }) => rowClass(isActive, collapsed)}
                >
                  <Icon
                    aria-hidden
                    className={cn("size-4 shrink-0", planned && "opacity-60")}
                  />
                  {collapsed ? (
                    <span className="sr-only">{title}</span>
                  ) : (
                    <>
                      <span
                        className={cn(
                          "truncate",
                          planned && "text-muted-foreground",
                        )}
                      >
                        {title}
                      </span>
                      {planned && (
                        <span className="ms-auto rounded-sm border border-dashed border-warning/40 px-1 text-[11px] leading-4 text-warning">
                          قيد البناء
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              );
              return (
                <li key={item.id}>
                  {collapsed ? (
                    <Hint text={planned ? `${title} (قيد البناء)` : title}>
                      {link}
                    </Hint>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** The name of an icon-only link, on hover and focus. */
function Hint({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="left">{text}</TooltipContent>
    </Tooltip>
  );
}

/**
 * An item that folds over its views. Open until the user folds it; folded,
 * it carries the current-page look when one of them is showing.
 */
function NavFold({
  id,
  title,
  icon: Icon,
  holdsCurrent,
  children,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  holdsCurrent: boolean;
  children: ReactElement[];
}) {
  const open = useUiStore((s) => !s.foldedNav.includes(id));
  const toggle = useUiStore((s) => s.toggleNavItem);
  return (
    <Collapsible.Root asChild open={open} onOpenChange={() => toggle(id)}>
      <li className="grid gap-0.5">
        <Collapsible.Trigger
          className={cn(
            rowClass(holdsCurrent && !open, false),
            "w-full text-start",
            holdsCurrent && "font-medium text-sidebar-foreground",
          )}
        >
          <Icon aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{title}</span>
          <ChevronDownIcon
            aria-hidden
            className={cn(
              "ms-auto size-4 shrink-0 transition-transform",
              !open && "rotate-90",
            )}
          />
        </Collapsible.Trigger>
        <Collapsible.Content asChild>
          <ul className="grid gap-0.5" aria-label={title}>
            {children}
          </ul>
        </Collapsible.Content>
      </li>
    </Collapsible.Root>
  );
}
