import { NavLink } from "react-router";
import { useGrants } from "@/auth/usePermission";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useEnabledModules } from "@/hooks/useModule";
import { useBranchMode } from "@/hooks/useBranchMode";
import { navBlocks, navSections } from "../navigation";

type SidebarNavProps = {
  /** Icons only (desktop collapsed). */
  collapsed?: boolean;
  /** Called after following a link (closes the mobile sheet). */
  onNavigate?: () => void;
};

/** Grouped links the current user may open (§15). */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const { enabled } = useEnabledModules();
  const { single } = useBranchMode();
  const sections = navBlocks(
    navSections(useGrants(), {
      modules: enabled,
      singleBranch: single,
      folded: true,
    }),
  );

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
              const Icon = item.icon;
              const planned = item.status === "planned";
              const link = (
                <NavLink
                  to={item.path}
                  end={item.path === "/"}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      "relative flex h-11 items-center gap-3 rounded-md px-3 text-body text-sidebar-foreground/80 transition-colors sm:h-9",
                      "hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                      "focus-visible:ring-sidebar-ring/50 focus-visible:ring-[3px] focus-visible:outline-none",
                      isActive &&
                        "bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full before:bg-primary",
                      collapsed && "justify-center px-0",
                    )
                  }
                >
                  <Icon
                    aria-hidden
                    className={cn("size-4 shrink-0", planned && "opacity-60")}
                  />
                  {collapsed ? (
                    <span className="sr-only">{item.title}</span>
                  ) : (
                    <>
                      <span
                        className={cn(
                          "truncate",
                          planned && "text-muted-foreground",
                        )}
                      >
                        {item.title}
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
                    <Tooltip>
                      <TooltipTrigger asChild>{link}</TooltipTrigger>
                      <TooltipContent side="left">
                        {item.title}
                        {planned && " (قيد البناء)"}
                      </TooltipContent>
                    </Tooltip>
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
