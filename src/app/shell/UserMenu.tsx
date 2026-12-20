import { useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  BlocksIcon,
  DatabaseIcon,
  FlaskConicalIcon,
  KeyRoundIcon,
  LogOutIcon,
  UserRoundIcon,
} from "lucide-react";
import { toast } from "sonner";
import { setDevModule, storedDataset, switchDataset } from "@/mocks/db";
import { useEnabledModules } from "@/hooks/useModule";
import { moduleRegistry } from "@/shared/modules";
import { dataSource } from "@/services";
import { useDemoUsers, useLogout, useMe } from "@/hooks/queries";
import { useAppContext } from "@/stores/appContext";
import { runDiscardingChanges } from "@/stores/unsavedChanges";
import { ChangePasswordDialog } from "@/features/users/components/ChangePasswordDialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const demoMode = import.meta.env.DEV && dataSource === "mock";

const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("");

/** Account menu; in development with mock data, also the demo-user switch. */
export function UserMenu() {
  const me = useMe();
  const navigate = useNavigate();
  const [changing, setChanging] = useState(false);
  const logout = useLogout();
  const name = me.data?.user.fullName ?? "";
  const roles = me.data?.roles.map((r) => r.name).join("، ") ?? "";

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`حساب ${name}`}
          className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full p-0.5 focus-visible:ring-[3px] focus-visible:ring-context-foreground/30 focus-visible:outline-none md:min-h-0 md:min-w-0 lg:rounded-md lg:pe-2.5"
        >
          <Avatar className="size-8 border border-context-foreground/20">
            <AvatarFallback className="bg-context-foreground/15 text-small text-context-foreground">
              {initials(name)}
            </AvatarFallback>
          </Avatar>
          <span className="grid text-start max-lg:hidden">
            <span className="max-w-40 truncate text-small font-medium">
              {name}
            </span>
            {demoMode && (
              <span className="text-caption text-context-foreground/70">
                مستخدم تجريبي
              </span>
            )}
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="grid gap-0.5">
            <span className="truncate">{name}</span>
            <span className="truncate text-caption font-normal text-muted-foreground">
              {roles}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => navigate("/settings")}>
              <UserRoundIcon />
              الملف الشخصي والإعدادات
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setChanging(true)}>
              <KeyRoundIcon />
              تغيير كلمة المرور
            </DropdownMenuItem>
            {demoMode && <DevUserSwitch />}
            {demoMode && <DevModulesSwitch />}
            {demoMode && <DevDatasetSwitch />}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() =>
            runDiscardingChanges(() => {
              const leave = () => navigate("/login");
              // With the API the server session ends first; the demo just leaves.
              if (dataSource === "http")
                void logout.mutateAsync().catch(() => undefined).finally(leave);
              else leave();
            })
          }
          >
            <LogOutIcon />
            تسجيل الخروج
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={changing} onOpenChange={setChanging} />
    </>
  );
}

/** Development + mock data only: act as one of the demo users. */
function DevUserSwitch() {
  const { currentUserId, setCurrentUser } = useAppContext();
  const users = useDemoUsers(demoMode);
  const qc = useQueryClient();

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <FlaskConicalIcon />
        التبديل إلى مستخدم تجريبي
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        <DropdownMenuRadioGroup
          value={currentUserId ?? ""}
          onValueChange={(id) =>
            runDiscardingChanges(() => {
              // Drop the previous user's cached data before switching.
              qc.clear();
              setCurrentUser(id);
            })
          }
        >
          {users.data?.map((u) => (
            <DropdownMenuRadioItem key={u.id} value={u.id}>
              <span className="grid">
                <span>{u.fullName}</span>
                <span className="text-caption text-muted-foreground">
                  {u.roleNames.join("، ")}
                </span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** Development + mock data only: switch product modules on and off (DEC-019). */
function DevModulesSwitch() {
  const { enabled } = useEnabledModules();
  const qc = useQueryClient();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <BlocksIcon />
        تفعيل الوحدات (تجريبي)
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        {moduleRegistry.map((m) => (
          <DropdownMenuCheckboxItem
            key={m.key}
            checked={enabled.includes(m.key)}
            disabled={m.key === "core"}
            // Keep the menu open to flip several at once.
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(on) => {
              const problem = setDevModule(m.key, on);
              if (problem) toast.error(problem);
              else void qc.invalidateQueries();
            }}
          >
            {m.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/**
 * Development + mock data only: the preview school, the full multi-branch
 * data or a brand-new empty school (to try the setup from scratch). Reloads, since the mock database is
 * built once per page load.
 */
function DevDatasetSwitch() {
  const current = storedDataset();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <DatabaseIcon />
        مجموعة البيانات (تجريبي)
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(v) =>
            runDiscardingChanges(() => {
              if (v === "demo" || v === "full" || v === "empty")
                switchDataset(v);
            })
          }
        >
          <DropdownMenuRadioItem value="demo">
            مدرسة المعاينة (فرع واحد)
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="full">
            بيانات كاملة متعددة الفروع
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="empty">
            مدرسة جديدة فارغة
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
