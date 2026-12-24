import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type StatCardProps = {
  label: string;
  value: ReactNode;
  /** One line of context under the value ("مقارنة بالشهر الماضي"). */
  hint?: ReactNode;
  icon?: ReactNode;
  loading?: boolean;
  className?: string;
};

/** One figure with its label. Values use tabular digits. */
function StatCard({
  label,
  value,
  hint,
  icon,
  loading = false,
  className,
}: StatCardProps) {
  return (
    <section
      data-slot="stat-card"
      aria-busy={loading || undefined}
      className={cn(
        "grid content-start gap-3 rounded-xl border bg-card p-5 text-card-foreground",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-small font-medium text-muted-foreground">
          {label}
        </h3>
        {icon && (
          <span
            aria-hidden
            className="grid size-8 place-items-center rounded-md bg-primary-subtle text-primary [&_svg]:size-4"
          >
            {icon}
          </span>
        )}
      </div>
      {loading ? (
        <Skeleton className="h-8 w-28" />
      ) : (
        <p className="tabular text-h2 font-semibold">{value}</p>
      )}
      {hint && !loading && (
        <p className="text-caption text-muted-foreground">{hint}</p>
      )}
    </section>
  );
}

export { StatCard, type StatCardProps };
