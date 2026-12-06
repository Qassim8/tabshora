import { MoneyText } from "@/components/ui/money-text";
import { cn } from "@/lib/utils";
import { money } from "@/shared/money";
import type { AccountSummary } from "@/shared/schemas";

/**
 * The family's figures for the year, one block per currency. Remaining and
 * overdue are what the collector looks at, so they are the large ones.
 */
export function FamilyFigures({
  summaries,
  showCurrency,
}: {
  summaries: readonly AccountSummary[];
  showCurrency: boolean;
}) {
  if (summaries.length === 0)
    return (
      <p className="rounded-xl border bg-card p-5 text-muted-foreground">
        لا رسوم على الأسرة في هذا العام.
      </p>
    );
  return (
    <div className="grid gap-3">
      {summaries.map((s) => (
        <section
          key={s.currency}
          aria-label={`أرقام الأسرة ${s.currency}`}
          className="grid gap-4 rounded-xl border bg-card p-5"
        >
          {showCurrency && (
            <p className="text-small font-medium text-muted-foreground">
              <bdi>{s.currency}</bdi>
            </p>
          )}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
            <Figure label="الصافي" value={money(s.netMinor, s.currency)} />
            <Figure label="المدفوع" value={money(s.paidMinor, s.currency)} />
            <Figure
              label="المتبقي"
              value={money(s.remainingMinor, s.currency)}
              large
            />
            {s.hasSchedule ? (
              <Figure
                label="المتأخر"
                value={money(s.overdueMinor, s.currency)}
                large
                danger={s.overdueMinor > 0}
              />
            ) : (
              <div className="col-span-2 grid gap-1 sm:col-span-1">
                <dt className="text-small text-muted-foreground">المتأخر</dt>
                <dd className="text-small text-muted-foreground">
                  لا جدول، فلا يُحسب متأخر
                </dd>
              </div>
            )}
          </dl>
          {(s.discountMinor !== 0 ||
            s.unscheduledMinor > 0 ||
            s.creditMinor > 0) && (
            <ul className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-3 text-small text-muted-foreground">
              {s.discountMinor !== 0 && (
                <li>
                  الخصومات:{" "}
                  <MoneyText value={money(-s.discountMinor, s.currency)} />
                </li>
              )}
              {s.unscheduledMinor > 0 && (
                <li className="font-medium text-foreground">
                  غير مجدول:{" "}
                  <MoneyText value={money(s.unscheduledMinor, s.currency)} />
                </li>
              )}
              {s.creditMinor > 0 && (
                <li>
                  رصيد للأسرة:{" "}
                  <MoneyText value={money(s.creditMinor, s.currency)} />
                </li>
              )}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function Figure({
  label,
  value,
  large = false,
  danger = false,
}: {
  label: string;
  value: ReturnType<typeof money>;
  large?: boolean;
  danger?: boolean;
}) {
  return (
    // On a phone a large figure takes the whole row, so two never collide.
    <div
      className={cn("grid min-w-0 gap-1", large && "col-span-2 sm:col-span-1")}
    >
      <dt
        className={cn(
          "text-small text-muted-foreground",
          large && "font-medium text-foreground",
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          large ? "text-2xl font-semibold sm:text-3xl" : "text-lg",
          danger && "text-destructive",
        )}
      >
        <MoneyText value={value} />
      </dd>
    </div>
  );
}
