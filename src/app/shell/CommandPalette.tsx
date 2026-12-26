import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { GraduationCapIcon } from "lucide-react";
import { useGrants } from "@/auth/usePermission";
import { useStudents } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { StatusBadge } from "@/components/ui/status-badge";
import { useEnabledModules } from "@/hooks/useModule";
import { isSearchable } from "@/shared/payerNumber";
import { navSections } from "../navigation";

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Ctrl/Cmd+K: find a student by name, number or guardian phone (through the
 * services, so scope rules apply), or jump to a page.
 */
export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate();
  const grants = useGrants();
  const { enabled } = useEnabledModules();
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query.trim(), 250);
  const searching = isSearchable(search);
  const canSeeStudents = navSections(grants, { modules: enabled }).some((s) =>
    s.items.some((i) => i.id === "students"),
  );

  const students = useStudents(
    { search, pageSize: 6 },
    { enabled: open && searching && canSeeStudents },
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const go = (to: string) => {
    onOpenChange(false);
    setQuery("");
    navigate(to);
  };

  const pages = navSections(grants, { modules: enabled }).flatMap((s) =>
    s.items
      .filter((i) => i.status === "ready")
      .map((i) => ({ ...i, groupLabel: s.label })),
  );
  const q = query.trim();
  const matchingPages = q
    ? pages.filter((p) => p.title.includes(q) || p.groupLabel.includes(q))
    : pages;

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        onOpenChange(next);
      }}
      shouldFilter={false}
      title="البحث السريع"
      description="ابحث عن طالب بالاسم أو الرقم أو هاتف ولي الأمر أو رقمه، أو انتقل إلى صفحة"
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="اسم الطالب أو رقمه أو هاتف ولي الأمر أو رقمه…"
      />
      <CommandList className="max-h-[min(60dvh,24rem)]">
        {canSeeStudents && searching && (
          <CommandGroup heading="الطلاب">
            {students.isPending || (students.isFetching && !students.data) ? (
              <div
                role="status"
                className="px-2 py-3 text-small text-muted-foreground"
              >
                جارٍ البحث…
              </div>
            ) : students.isError ? (
              <div
                role="alert"
                className="px-2 py-3 text-small text-destructive"
              >
                تعذّر البحث عن الطلاب
              </div>
            ) : students.data.items.length === 0 ? (
              <div className="px-2 py-3 text-small text-muted-foreground">
                لا يوجد طالب مطابق في الفرع والعام المحددين
              </div>
            ) : (
              students.data.items.map((s) => (
                <CommandItem
                  key={s.id}
                  value={`student-${s.id}`}
                  onSelect={() =>
                    go(`/students?q=${encodeURIComponent(s.studentNumber)}`)
                  }
                >
                  <GraduationCapIcon />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate">{s.fullName}</span>
                    <span className="tabular truncate text-caption text-muted-foreground">
                      {s.studentNumber}
                      {s.gradeName && `، ${s.gradeName}`}
                      {s.sectionName && ` - ${s.sectionName}`}
                    </span>
                  </span>
                  <StatusBadge kind="student" status={s.status} />
                </CommandItem>
              ))
            )}
          </CommandGroup>
        )}
        {matchingPages.length > 0 && (
          <CommandGroup heading="الصفحات">
            {matchingPages.map((p) => {
              const Icon = p.icon;
              return (
                <CommandItem
                  key={p.id}
                  value={`page-${p.id}`}
                  onSelect={() => go(p.path)}
                >
                  <Icon />
                  <span>{p.title}</span>
                  <span className="ms-auto text-caption text-muted-foreground">
                    {p.groupLabel}
                  </span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}
        {matchingPages.length === 0 && !(canSeeStudents && searching) && (
          <p className="py-6 text-center text-small text-muted-foreground">
            لا نتائج
          </p>
        )}
      </CommandList>
    </CommandDialog>
  );
}
