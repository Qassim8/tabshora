import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageSection } from "@/components/ui/page-section";
import { cn } from "@/lib/utils";
import type { Id, SectionEntryProgress } from "@/shared/schemas";

const NONE = "__none__";

type Props = {
  sections: readonly SectionEntryProgress[];
  activeId: Id | null;
  onPick: (id: Id | null) => void;
  /** Present only for users who may distribute work. */
  assignees: readonly { id: Id; name: string }[] | null;
  onAssign: (sectionId: Id, userId: Id | null) => void;
  assigning: boolean;
};

/** Progress per section, who is responsible, and (for managers) who to assign. */
export function PlatformSections({
  sections,
  activeId,
  onPick,
  assignees,
  onAssign,
  assigning,
}: Props) {
  if (sections.length === 0) return null;
  return (
    <PageSection
      title="التقدّم حسب الشعبة"
      description="اضغط شعبة لعرض طلابها فقط."
    >
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {sections.map((s) => {
          const active = s.sectionId === activeId;
          const label = `${s.gradeName} - ${s.sectionName}`;
          return (
            <li
              key={s.sectionId}
              className={cn(
                "grid gap-2 rounded-lg border p-3",
                active && "border-primary bg-primary-subtle",
              )}
            >
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onPick(active ? null : s.sectionId)}
                className="grid gap-1.5 rounded-sm text-start focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-small font-medium">{label}</span>
                  <span className="tabular text-small font-semibold">
                    {s.percent}%
                  </span>
                </span>
                <span
                  role="progressbar"
                  aria-label={`تقدّم ${label}`}
                  aria-valuenow={s.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <span
                    className={cn(
                      "block h-full",
                      s.percent === 100 ? "bg-success" : "bg-primary",
                    )}
                    style={{ width: `${s.percent}%` }}
                  />
                </span>
                <span className="text-caption text-muted-foreground">
                  <span className="tabular">{s.entered}</span> من{" "}
                  <span className="tabular">{s.total}</span> أُدخل
                  {s.needsFix > 0 && (
                    <>
                      {" · "}
                      <span className="tabular">{s.needsFix}</span> يحتاج تصحيحاً
                    </>
                  )}
                </span>
              </button>
              {assignees ? (
                <Select
                  value={s.assignedTo?.id ?? NONE}
                  disabled={assigning}
                  onValueChange={(v) => onAssign(s.sectionId, v === NONE ? null : v)}
                >
                  <SelectTrigger
                    aria-label={`الموظف المسؤول عن ${label}`}
                    className="w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>غير موزّعة</SelectItem>
                    {assignees.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-caption text-muted-foreground">
                  {s.assignedTo ? `المسؤول: ${s.assignedTo.name}` : "غير موزّعة"}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </PageSection>
  );
}
