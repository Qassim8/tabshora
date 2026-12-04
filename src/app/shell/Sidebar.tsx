import { PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { useUiStore } from "@/stores/ui";
import { cn } from "@/lib/utils";
import { Brand } from "./Brand";
import { SidebarNav } from "./SidebarNav";

/** Desktop sidebar (lg and up); collapses to icons. */
export function Sidebar() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggle = useUiStore((s) => s.toggleSidebar);

  return (
    <aside
      data-collapsed={collapsed || undefined}
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
        collapsed ? "w-16" : "w-64",
      )}
    >
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-sidebar-border",
          collapsed ? "justify-center" : "px-5",
        )}
      >
        <Brand compact={collapsed} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SidebarNav collapsed={collapsed} />
      </div>
      <div
        className={cn(
          "flex shrink-0 border-t border-sidebar-border p-2",
          collapsed ? "justify-center" : "justify-end",
        )}
      >
        <IconButton
          label={collapsed ? "توسيع القائمة" : "طي القائمة"}
          icon={
            collapsed ? (
              <PanelRightOpenIcon className="ltr:-scale-x-100" />
            ) : (
              <PanelRightCloseIcon className="ltr:-scale-x-100" />
            )
          }
          aria-expanded={!collapsed}
          onClick={toggle}
        />
      </div>
    </aside>
  );
}
