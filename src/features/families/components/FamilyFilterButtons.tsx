import { cn } from "@/lib/utils";
import { familyFilterLabels } from "@/shared/labels";
import type { FamilyFilter } from "@/shared/schemas";
import type { FamilyCounts } from "@/services";

type Shown = Exclude<FamilyFilter, "no_schedule">;
const SHOWN: readonly Shown[] = ["overdue", "remaining", "paid"];

/** «الكل | عليهم متأخرات | عليهم متبقٍ | مسددون» with how many each has. */
export function FamilyFilterButtons({
  value,
  counts,
  onChange,
}: {
  value: FamilyFilter | undefined;
  counts: FamilyCounts | undefined;
  onChange: (v: FamilyFilter | null) => void;
}) {
  const options: { key: Shown | null; label: string; count?: number }[] = [
    { key: null, label: "الكل", count: counts?.all },
    ...SHOWN.map((k) => ({
      key: k,
      label: familyFilterLabels[k],
      count: counts?.[k],
    })),
  ];
  return (
    <div
      role="group"
      aria-label="عرض أولياء الأمور"
      className="flex min-w-0 flex-wrap gap-2"
    >
      {options.map((o) => {
        const active = (value ?? null) === o.key;
        return (
          <button
            key={o.key ?? "all"}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.key)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:h-9",
              active
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card hover:bg-accent",
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  "tabular rounded-full px-2 text-xs",
                  active ? "bg-primary-foreground/20" : "bg-muted",
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
