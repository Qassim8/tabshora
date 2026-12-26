import { Link } from "react-router";
import { ArrowLeftIcon } from "lucide-react";
import { MoneyText } from "@/components/ui/money-text";
import { PayerNumber } from "@/components/ui/payer-number";
import { QueryState } from "@/components/ui/query-state";
import { useFamily, useStudentAccount } from "@/hooks/queries";
import { useCurrencyVisibility } from "@/hooks/useCurrencyVisibility";
import { cn } from "@/lib/utils";
import { money } from "@/shared/money";
import type { Enrollment, Id } from "@/shared/schemas";
import { StudentFeesButton } from "@/features/families/components/StudentFeesButton";

/**
 * The top of the student's profile (DEC-028): who pays for this child, what
 * is still owed and overdue on them, and one link to their page, where
 * payment dates and payments live.
 */
export function StudentFamilyCard({
  studentId,
  enrollment,
}: {
  studentId: Id;
  enrollment: Enrollment | null;
}) {
  const account = useStudentAccount(studentId);
  return (
    <QueryState query={account}>
      {(a) =>
        a.familyAccountId === null ? (
          <p className="rounded-2xl border bg-card p-4 text-muted-foreground">
            لم يُحدَّد ولي أمر يدفع رسوم هذا الطالب.
          </p>
        ) : (
          <PayerCard
            familyAccountId={a.familyAccountId}
            payerName={a.guardianName ?? ""}
            hasFees={a.charges.length > 0}
            enrollment={enrollment}
          />
        )
      }
    </QueryState>
  );
}

function PayerCard({
  familyAccountId,
  payerName,
  hasFees,
  enrollment,
}: {
  familyAccountId: Id;
  payerName: string;
  hasFees: boolean;
  enrollment: Enrollment | null;
}) {
  const family = useFamily(familyAccountId);
  const { isVisible } = useCurrencyVisibility();
  const summaries = (family.data?.summaries ?? []).filter((s) =>
    isVisible(s.currency),
  );
  return (
    <section
      aria-label={`ولي الأمر الدافع: ${payerName}`}
      className="grid gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <p className="text-small text-muted-foreground">يدفع رسومه</p>
          <p className="text-lg font-semibold">{payerName}</p>
          <PayerNumber
            value={family.data?.account.payerNumber}
            className="text-small text-muted-foreground"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {enrollment && (
            <StudentFeesButton enrollment={enrollment} hasFees={hasFees} />
          )}
          <Link
            to={`/families/${familyAccountId}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:min-h-9"
          >
            فتح صفحة {payerName}
            <ArrowLeftIcon className="size-4" aria-hidden />
          </Link>
        </div>
      </div>
      {summaries.length > 0 && (
        <dl className="grid gap-3 sm:grid-cols-2">
          {summaries.map((s) => {
            const late = s.hasSchedule && s.overdueMinor > 0;
            return (
              <div key={s.currency} className="contents">
                <div className="grid gap-1">
                  <dt className="text-small font-medium">
                    المتبقي على {payerName}
                  </dt>
                  <dd className="text-2xl font-bold">
                    <MoneyText value={money(s.remainingMinor, s.currency)} />
                  </dd>
                </div>
                <div className="grid gap-1">
                  <dt
                    className={cn(
                      "text-small font-medium",
                      late && "text-warning",
                    )}
                  >
                    المتأخر
                  </dt>
                  <dd>
                    {s.hasSchedule ? (
                      <MoneyText
                        value={money(s.overdueMinor, s.currency)}
                        className={cn(
                          "text-2xl font-bold",
                          late && "text-warning",
                        )}
                      />
                    ) : (
                      <span className="text-small text-muted-foreground">
                        لا مواعيد دفع
                      </span>
                    )}
                  </dd>
                </div>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}
