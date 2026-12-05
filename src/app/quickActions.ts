import {
  FileUpIcon,
  SearchIcon,
  UserPlusIcon,
  type LucideIcon,
} from "lucide-react";
import { isModuleEnabled, type ModuleKey } from "@/shared/modules";
import { can } from "@/shared/permissions";
import type { Grant, PermissionAction, Resource } from "@/shared/schemas";

/**
 * The dashboard's quick actions: one registry, extended by each module as it
 * is built (record a payment, arrears, close the cashbox…). An action shows
 * only if it is built, its module is on and the user may do it.
 */
export type QuickAction = {
  key: string;
  label: string;
  icon: LucideIcon;
  /** A page to open, or a command handled by the dashboard. */
  target: { route: string } | { command: "search" };
  permission: { resource: Resource; action: PermissionAction } | null;
  module: ModuleKey;
  /** Lower comes first. */
  priority: number;
  /** Only actions marked built are offered (§21.4: no dead buttons). */
  built: boolean;
};

export const quickActions: readonly QuickAction[] = [
  {
    key: "register-student",
    label: "تسجيل طالب",
    icon: UserPlusIcon,
    target: { route: "/students?register=1" },
    permission: { resource: "students", action: "create" },
    module: "core",
    priority: 10,
    built: true,
  },
  {
    key: "import-students",
    label: "استيراد طلاب",
    icon: FileUpIcon,
    target: { route: "/students/import" },
    permission: { resource: "students", action: "create" },
    module: "core",
    priority: 15,
    built: true,
  },
  {
    key: "find-student",
    label: "بحث عن طالب",
    icon: SearchIcon,
    target: { command: "search" },
    permission: { resource: "students", action: "view" },
    module: "core",
    priority: 20,
    built: true,
  },
];

export function quickActionsFor(
  grants: readonly Grant[],
  modules: readonly ModuleKey[] | ReadonlySet<ModuleKey>,
  list: readonly QuickAction[] = quickActions,
): QuickAction[] {
  return list
    .filter(
      (a) =>
        a.built &&
        isModuleEnabled(modules, a.module) &&
        (a.permission === null ||
          can(grants, a.permission.action, a.permission.resource)),
    )
    .sort((a, b) => a.priority - b.priority);
}
