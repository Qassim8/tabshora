import { MoneyText } from "@/components/ui/money-text";
import { cn } from "@/lib/utils";
import { money } from "@/shared/money";
import type { AccountSummary } from "@/shared/schemas";

/**
 * What is left and what is late, large: the two numbers the person at the
 * desk looks for (DEC-028). The rest of the year's figures stay small below.
 */
export function FamilyFigures({
  summaries,
  showCurrency,
  payerName,
}: {
  summaries: readonly AccountSummary[];
  showCurrency: boolean;
  payerName: string;
}) {
  if (summaries.length === 0)
    return (
      <p className="rounded-2xl border bg-card p-5 text-muted-foreground">
        لا رسوم على أبناء {payerName} في هذا العام.
      </p>
    );
  return (
    <div className="grid gap-3">
      {summaries.map((s) => {
        const late = s.hasSchedule && s.overdueMinor > 0;
        return (
          <section
            key={s.currency}
            aria-label={`المبالغ ${s.currency}`}
            className="grid gap-4 rounded-2xl border bg-card p-5"
          >
            {showCurrency && (
              <p className="text-small font-medium text-muted-foreground">
                <bdi>{s.currency}</bdi>
              </p>
            )}
            <dl className="-m-3 grid gap-2 sm:grid-cols-2">
              <div className="grid min-w-0 gap-1 p-3">
                <dt className="font-medium">المتبقي على {payerName}</dt>
                <dd className="text-3xl font-bold sm:text-4xl">
                  <MoneyText value={money(s.remainingMinor, s.currency)} />
                </dd>
              </div>
              <div
                className={cn(
                  "grid min-w-0 gap-1 rounded-xl p-3",
                  late && "bg-warning-subtle",
                )}
              >
                <dt className={cn("font-medium", late && "text-warning")}>
                  المتأخر
                </dt>
                <dd>
                  {s.hasSchedule ? (
                    <MoneyText
                      value={money(s.overdueMinor, s.currency)}
                      className={cn(
                        "text-3xl font-bold sm:text-4xl",
                        late && "text-warning",
                      )}
                    />
                  ) : (
                    <span className="text-small text-muted-foreground">
                      لا مواعيد دفع، فلا يُحسب متأخر
                    </span>
                  )}
                </dd>
              </div>
            </dl>
            <ul className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-3 text-small text-muted-foreground">
              <li>
                المطلوب هذا العام:{" "}
                <MoneyText value={money(s.netMinor, s.currency)} />
              </li>
              <li>
                المدفوع: <MoneyText value={money(s.paidMinor, s.currency)} />
              </li>
              {s.discountMinor !== 0 && (
                <li>
                  الخصومات:{" "}
                  <MoneyText value={money(-s.discountMinor, s.currency)} />
                </li>
              )}
              {s.creditMinor > 0 && (
                <li>
                  رصيد لولي الأمر:{" "}
                  <MoneyText value={money(s.creditMinor, s.currency)} />
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
