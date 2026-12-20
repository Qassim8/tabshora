import { useState } from "react";
import {
  ArchiveIcon,
  Building2Icon,
  CalendarRangeIcon,
  MenuIcon,
  SearchIcon,
} from "lucide-react";
import { hasSchoolScope } from "@/shared/permissions";
import { useAcademicYears, useBranches, useMe } from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import { ALL_BRANCHES, useAppContext } from "@/stores/appContext";
import { runDiscardingChanges } from "@/stores/unsavedChanges";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { Brand } from "./Brand";
import { SidebarNav } from "./SidebarNav";
import { UserMenu } from "./UserMenu";

const barControl =
  "border-context-foreground/15 bg-context-foreground/10 text-context-foreground shadow-none hover:bg-context-foreground/15 focus-visible:border-context-foreground/40 focus-visible:ring-context-foreground/25 data-[placeholder]:text-context-foreground/70 [&_svg:not([class*='text-'])]:text-context-foreground/70";

/**
 * The working context, always in view (analysis doc §15.1): branch and
 * academic year. Turns amber with a read-only badge on an archived year.
 */
export function ContextBar({ onOpenSearch }: { onOpenSearch: () => void }) {
  const [navOpen, setNavOpen] = useState(false);
  const { branch, academicYearId, setBranch, setAcademicYear } =
    useAppContext();
  const branches = useBranches();
  const years = useAcademicYears();
  const me = useMe();
  const { single } = useBranchMode();
  const schoolWide = me.data ? hasSchoolScope(me.data.grants) : false;
  const year = years.data?.find((y) => y.id === academicYearId);
  const archived = Boolean(year?.archivedAt);

  return (
    <header
      data-readonly={archived || undefined}
      className={cn(
        "sticky top-0 z-30 text-context-foreground transition-colors",
        archived
          ? "bg-context-readonly [--context-foreground:var(--context-readonly-foreground)]"
          : "bg-context",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-5 lg:h-16 lg:flex-nowrap lg:py-0">
        {/* Mobile and tablet: the sidebar lives in a sheet. */}
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          aria-label="فتح القائمة"
          className="grid size-11 place-items-center rounded-md hover:bg-context-foreground/10 focus-visible:ring-[3px] focus-visible:ring-context-foreground/25 focus-visible:outline-none md:size-9 lg:hidden"
        >
          <MenuIcon className="size-5" />
        </button>

        <div className={cn(
            "order-last grid w-full gap-2 sm:order-none sm:flex sm:w-auto sm:items-center",
            single ? "grid-cols-1" : "grid-cols-2",
          )}>
          {!single && (
            <Select
              value={branch ?? undefined}
              onValueChange={(v) => runDiscardingChanges(() => setBranch(v))}
              disabled={!branches.data}
            >
              <SelectTrigger
                aria-label="الفرع"
                className={cn("w-full min-w-0 sm:w-52", barControl)}
              >
                <Building2Icon aria-hidden />
                <SelectValue placeholder="الفرع" />
              </SelectTrigger>
              <SelectContent>
                {schoolWide && (
                  <SelectItem value={ALL_BRANCHES}>كل الفروع</SelectItem>
                )}
                {branches.data?.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

          )}

          <Select
            value={academicYearId ?? undefined}
            onValueChange={(v) =>
              runDiscardingChanges(() => setAcademicYear(v))
            }
            disabled={!years.data}
          >
            <SelectTrigger
              aria-label="العام الدراسي"
              className={cn("w-full min-w-0 sm:w-44", barControl)}
            >
              <CalendarRangeIcon aria-hidden />
              <SelectValue placeholder="العام الدراسي" />
            </SelectTrigger>
            <SelectContent>
              {years.data?.map((y) => (
                <SelectItem
                  key={y.id}
                  value={y.id}
                  hint={
                    y.archivedAt ? "مؤرشف" : y.isCurrent ? "الحالي" : undefined
                  }
                >
                  <bdi className="tabular">{y.name}</bdi>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {archived && (
          <p
            role="status"
            className="flex items-center gap-1.5 rounded-md bg-context-foreground/15 px-2.5 py-1 text-small font-medium"
          >
            <ArchiveIcon aria-hidden className="size-4" />
            <span>
              عام مؤرشف<span className="max-sm:hidden">: للعرض فقط</span>
            </span>
          </p>
        )}

        <div className="ms-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex h-11 items-center gap-2 rounded-md border border-context-foreground/15 bg-context-foreground/10 px-2.5 text-small text-context-foreground/80 hover:bg-context-foreground/15 focus-visible:ring-[3px] focus-visible:ring-context-foreground/25 focus-visible:outline-none max-md:w-11 max-md:justify-center md:h-9"
          >
            <SearchIcon aria-hidden className="size-4" />
            <span className="max-md:sr-only">بحث عن طالب</span>
            <kbd
              dir="ltr"
              className="rounded-sm border border-context-foreground/20 px-1 font-sans text-caption max-md:hidden"
            >
              Ctrl K
            </kbd>
          </button>
          <UserMenu />
        </div>
      </div>

      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent
          side="start"
          size="sm"
          className="w-[85%] max-w-72 gap-0 bg-sidebar p-0 sm:max-w-72"
        >
          <SheetTitle className="sr-only">القائمة الرئيسية</SheetTitle>
          <div className="flex h-16 shrink-0 items-center border-b border-sidebar-border px-5">
            <Brand />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <SidebarNav onNavigate={() => setNavOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}
