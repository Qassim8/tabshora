import { useState } from "react";
import { Link } from "react-router";
import {
  AlertTriangleIcon,
  CircleDashedIcon,
  FileTextIcon,
  LockIcon,
  PlayIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MoneyText } from "@/components/ui/money-text";
import { usePermission } from "@/auth/usePermission";
import { useCashDay, useCashOverview } from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { dayState } from "@/shared/cashDay";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { CashOverviewItem } from "@/shared/schemas";
import { StatementSheet } from "./StatementSheet";

/** «أين أنا من اليوم؟»: not started, working, or closed with its statement. */
function BoxDay({ b, several }: { b: CashOverviewItem; several: boolean }) {
  const [statement, setStatement] = useState(false);
  const state = dayState(b);
  const late = b.pendingDays.filter((d) => d < b.today);
  // The statement is only fetched once the day is closed.
  const day = useCashDay(state === "closed" ? b.cashboxId : null, b.today);
  const m = (v: number) => money(v, b.currency);

  return (
    <div className="grid gap-3">
      {late.length > 0 && (
        <Link
          to={`/cash?box=${b.cashboxId}&date=${late[0]}`}
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive-subtle p-3 text-small font-medium text-destructive focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            لم يُقفل يوم {formatDateAr(late[0] ?? b.today)}
            {late.length > 1 && ` (وأيام أخرى: ${late.length - 1})`}؛ أقفله أولاً.
          </span>
        </Link>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex items-center gap-2 font-semibold">
          {state === "closed" ? (
            <LockIcon className="size-5 text-success" aria-hidden />
          ) : state === "working" ? (
            <PlayIcon className="size-5 text-primary" aria-hidden />
          ) : (
            <CircleDashedIcon className="size-5 text-muted-foreground" aria-hidden />
          )}
          {several && `${b.branchName}: `}
          {state === "closed"
            ? "أُقفل يومك"
            : state === "working"
              ? "جارٍ العمل"
              : "لم تبدأ اليوم بعد"}
        </span>

        {state === "working" && (
          <>
            <span className="text-small text-muted-foreground">
              إيصالات: <strong className="tabular text-foreground">{b.receiptsCount}</strong>
            </span>
            <span className="text-small text-muted-foreground">
              مصروفات: <strong className="tabular text-foreground">{b.expensesCount}</strong>
            </span>
            <span className="text-small text-muted-foreground">
              المتوقع في الدرج:{" "}
              <MoneyText
                value={m(b.expectedMinor)}
                className="text-lead font-bold text-foreground"
              />
            </span>
          </>
        )}
        {state === "closed" && (
          <span className="text-small text-muted-foreground">
            المتوقع في الدرج:{" "}
            <MoneyText value={m(b.expectedMinor)} className="font-semibold text-foreground" />
          </span>
        )}
        {state === "not_started" && (
          <span className="text-small text-muted-foreground">
            ابدأ باستلام دفعة أو تسجيل مصروف.
          </span>
        )}

        <span className="ms-auto flex gap-2">
          {state === "closed" ? (
            <Button
              variant="outline"
              size="md"
              disabled={!day.data?.closing}
              loading={day.isPending}
              onClick={() => setStatement(true)}
            >
              <FileTextIcon aria-hidden />
              عرض البيان
            </Button>
          ) : (
            <Button asChild variant={state === "working" ? "primary" : "outline"} size="md">
              <Link to={`/cash?box=${b.cashboxId}`}>
                {state === "working" ? "إقفال اليوم" : "الصندوق"}
              </Link>
            </Button>
          )}
        </span>
      </div>

      {statement && day.data?.closing && (
        <StatementSheet view={day.data} onOpenChange={setStatement} />
      )}
    </div>
  );
}

/**
 * The collector's one card for the day, in place of the short cash card:
 * where am I today, with the warning when an earlier day was never closed.
 */
export function DayCard() {
  const on = useModule("cash");
  const may = usePermission("view", "cashboxes");
  const overview = useCashOverview({ enabled: on && may });
  if (!on || !may || !overview.data || overview.data.length === 0) return null;
  return (
    <section
      aria-label="أين أنا من اليوم؟"
      className="grid gap-4 rounded-xl border bg-card p-4"
    >
      <h2 className="text-title font-semibold">أين أنا من اليوم؟</h2>
      {overview.data.map((b) => (
        <BoxDay key={b.cashboxId} b={b} several={overview.data.length > 1} />
      ))}
    </section>
  );
}
