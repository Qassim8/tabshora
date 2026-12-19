import { Link } from "react-router";
import { AlertTriangleIcon, ChevronLeftIcon, LandmarkIcon } from "lucide-react";
import { MoneyText } from "@/components/ui/money-text";
import { usePermission } from "@/auth/usePermission";
import { useCashOverview } from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";

/**
 * One short card on the home page: the cash expected in the drawer today,
 * and a warning when an earlier day with cash is still open (DEC-030).
 */
export function CashHomeCard() {
  const on = useModule("cash");
  const may = usePermission("view", "cashboxes");
  const overview = useCashOverview({ enabled: on && may });
  if (!on || !may || !overview.data || overview.data.length === 0) return null;
  return (
    <section
      aria-label="الصندوق"
      className="grid gap-2 rounded-xl border bg-card p-4"
    >
      {overview.data.map((b) => {
        const late = b.pendingDays.filter((d) => d < b.today);
        return (
          <Link
            key={b.cashboxId}
            to={`/cash?box=${b.cashboxId}`}
            className="grid gap-1 rounded-lg p-1 transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <LandmarkIcon className="size-5 text-primary" aria-hidden />
              <span className="font-semibold">
                {overview.data.length > 1
                  ? `صندوق ${b.branchName}`
                  : "صندوق اليوم"}
              </span>
              <span className="text-small text-muted-foreground">
                المتوقع:{" "}
                <MoneyText
                  value={money(b.expectedMinor, b.currency)}
                  className="text-lead font-bold text-foreground"
                />
              </span>
              <span className="text-small text-muted-foreground">
                {b.todayClosed ? "أُقفل اليوم" : "مفتوح"}
              </span>
              <ChevronLeftIcon
                className="ms-auto size-4 text-muted-foreground"
                aria-hidden
              />
            </span>
            {late.length > 0 && (
              <span className="flex items-center gap-2 text-small font-medium text-destructive">
                <AlertTriangleIcon className="size-4" aria-hidden />
                لم يُقفل يوم {formatDateAr(late[0] ?? b.today)}
                {late.length > 1 && ` (أيام غير مقفلة: ${late.length})`}
              </span>
            )}
          </Link>
        );
      })}
    </section>
  );
}
