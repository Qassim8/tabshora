import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ExpiryState } from "@/shared/identity";

/** "6/8" with a thin bar; the number is the information, the bar a glance. */
export function CompletenessMeter({
  filled,
  total,
  className,
}: {
  filled: number;
  total: number;
  className?: string;
}) {
  const full = filled === total;
  return (
    <div
      role="img"
      aria-label={`اكتمال البيانات ${filled} من ${total}`}
      className={cn("flex items-center gap-3", className)}
    >
      <div className="h-2 w-28 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full", full ? "bg-success" : "bg-primary")}
          style={{ width: `${total === 0 ? 0 : (filled / total) * 100}%` }}
        />
      </div>
      <span className="tabular text-small font-medium">
        {filled}/{total}
      </span>
    </div>
  );
}

/** Expired / expiring / (nothing when fine). */
export function ExpiryBadge({
  state,
  daysLeft,
}: {
  state: ExpiryState;
  daysLeft: number | null;
}) {
  if (state === "expired")
    return (
      <Badge variant="danger">
        منتهية منذ {Math.abs(daysLeft ?? 0)} يوماً
      </Badge>
    );
  if (state === "expiring")
    return (
      <Badge variant="warning">
        {daysLeft === 0 ? "تنتهي اليوم" : `تنتهي بعد ${daysLeft} يوماً`}
      </Badge>
    );
  return null;
}
