import { Link } from "react-router";
import { MoneyText } from "@/components/ui/money-text";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useStudentAccount } from "@/hooks/queries";
import { useCurrencyVisibility } from "@/hooks/useCurrencyVisibility";
import { money } from "@/shared/money";
import type { Enrollment, Id } from "@/shared/schemas";
import { StudentFeesButton } from "@/features/families/components/StudentFeesButton";

/**
 * The student's share of the family account (DEC-024): what is charged on
 * this child, and the part of the family's payments the system allocated to
 * it. Payments and the schedule live on the family account.
 */
export function FinanceTab({
  studentId,
  enrollment,
}: {
  studentId: Id;
  enrollment: Enrollment | null;
}) {
  const account = useStudentAccount(studentId);
  const { isVisible } = useCurrencyVisibility();
  return (
    <QueryState query={account}>
      {(a) => (
        <div className="grid gap-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">حالة الأسرة:</span>
              <StatusBadge kind="standing" status={a.standing} />
              {a.familyAccountId && (
                <Link
                  to={`/families/${a.familyAccountId}`}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  حساب الأسرة
                  {a.guardianName ? ` (${a.guardianName})` : ""}
                </Link>
              )}
            </div>
            {enrollment && (
              <StudentFeesButton
                enrollment={enrollment}
                hasFees={a.charges.length > 0}
              />
            )}
          </div>

          {a.shares
            .filter((s) => isVisible(s.currency))
            .map((s) => (
              <section
                key={s.currency}
                aria-label={`حصة الطالب ${s.currency}`}
                className="grid gap-3 sm:grid-cols-3"
              >
                <StatCard
                  label="الصافي"
                  value={<MoneyText value={money(s.netMinor, s.currency)} />}
                />
                <StatCard
                  label="حصته من المدفوع"
                  value={<MoneyText value={money(s.paidMinor, s.currency)} />}
                  hint="توزيع داخلي تلقائي"
                />
                <StatCard
                  label="المتبقي"
                  value={
                    <MoneyText value={money(s.remainingMinor, s.currency)} />
                  }
                />
              </section>
            ))}

          <PageSection title="بنود الرسوم" bare>
            {a.charges.length === 0 ? (
              <p className="text-muted-foreground">
                لا رسوم على الطالب في هذا العام.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>البند</TableHead>
                      <TableHead className="text-end">المبلغ</TableHead>
                      <TableHead className="text-end">الخصومات</TableHead>
                      <TableHead className="text-end">الصافي</TableHead>
                      <TableHead className="text-end">
                        حصته من المدفوع
                      </TableHead>
                      <TableHead className="text-end">المتبقي</TableHead>
                      <TableHead>الحالة</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {a.charges.map((v) => (
                      <TableRow key={v.charge.id}>
                        <TableCell>{v.charge.description}</TableCell>
                        <TableCell className="text-end">
                          <MoneyText
                            value={money(
                              v.charge.amountMinor,
                              v.charge.currency,
                            )}
                          />
                        </TableCell>
                        <TableCell className="text-end">
                          <MoneyText
                            value={money(
                              v.adjustments.reduce(
                                (s, x) => s + x.amountMinor,
                                0,
                              ),
                              v.charge.currency,
                            )}
                          />
                        </TableCell>
                        <TableCell className="text-end">
                          <MoneyText
                            value={money(v.netMinor, v.charge.currency)}
                          />
                        </TableCell>
                        <TableCell className="text-end">
                          <MoneyText
                            value={money(v.paidMinor, v.charge.currency)}
                          />
                        </TableCell>
                        <TableCell className="text-end">
                          <MoneyText
                            value={money(v.remainingMinor, v.charge.currency)}
                          />
                        </TableCell>
                        <TableCell>
                          <StatusBadge kind="charge" status={v.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <p className="mt-2 text-small text-muted-foreground">
              الحصة من المدفوع للعلم فقط: توزيع داخلي تلقائي لدفعات الأسرة على
              بنود أبنائها.
            </p>
          </PageSection>
        </div>
      )}
    </QueryState>
  );
}
