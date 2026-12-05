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
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { Id } from "@/shared/schemas";

/** Read-only summary of the student's fees. Payments are recorded elsewhere. */
export function FinanceTab({ studentId }: { studentId: Id }) {
  const account = useStudentAccount(studentId);
  const { isVisible } = useCurrencyVisibility();
  return (
    <QueryState
      query={account}
      isEmpty={(a) => a.charges.length === 0 && a.payments.length === 0}
      emptyText="لا توجد رسوم أو مدفوعات على هذا الطالب بعد"
    >
      {(a) => (
        <div className="grid gap-6">
          {a.summaries
            .filter((s) => isVisible(s.currency))
            .map((s) => (
              <section
                key={s.currency}
                aria-label={`ملخص ${s.currency}`}
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              >
                <StatCard
                  label="الصافي المستحق"
                  value={<MoneyText value={money(s.netMinor, s.currency)} />}
                  hint={
                    s.discountMinor > 0 ? (
                      <>
                        بعد خصم{" "}
                        <MoneyText value={money(s.discountMinor, s.currency)} />
                      </>
                    ) : undefined
                  }
                />
                <StatCard
                  label="المدفوع"
                  value={<MoneyText value={money(s.paidMinor, s.currency)} />}
                />
                <StatCard
                  label="المتبقي"
                  value={
                    <MoneyText value={money(s.remainingMinor, s.currency)} />
                  }
                />
                <StatCard
                  label="المتأخر"
                  value={
                    <MoneyText value={money(s.overdueMinor, s.currency)} />
                  }
                  className={
                    s.overdueMinor > 0 ? "border-destructive/40" : undefined
                  }
                />
              </section>
            ))}

          <PageSection title="الأقساط" bare>
            {a.charges.length === 0 ? (
              <p className="text-muted-foreground">لا توجد أقساط.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>البند</TableHead>
                      <TableHead>الاستحقاق</TableHead>
                      <TableHead className="text-end">المبلغ</TableHead>
                      <TableHead className="text-end">المتبقي</TableHead>
                      <TableHead>الحالة</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {a.charges.map(({ charge, status, balance }) => (
                      <TableRow key={charge.id}>
                        <TableCell>{charge.description}</TableCell>
                        <TableCell>{formatDateAr(charge.dueDate)}</TableCell>
                        <TableCell className="text-end">
                          <MoneyText
                            value={money(charge.amountMinor, charge.currency)}
                          />
                        </TableCell>
                        <TableCell className="text-end">
                          <MoneyText value={balance} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge kind="charge" status={status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </PageSection>

          <PageSection title="سندات القبض" bare>
            {a.payments.length === 0 ? (
              <p className="text-muted-foreground">لا توجد مدفوعات.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>رقم السند</TableHead>
                      <TableHead>تاريخ القبض</TableHead>
                      <TableHead className="text-end">المبلغ</TableHead>
                      <TableHead>الحالة</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {a.payments.map(({ payment, lines }) => (
                      <TableRow key={payment.id}>
                        <TableCell className="tabular">
                          {payment.number ?? "مسودة"}
                        </TableCell>
                        <TableCell>
                          {formatDateAr(payment.receivedOn)}
                        </TableCell>
                        <TableCell className="text-end">
                          {lines.map((l) => (
                            <MoneyText
                              key={l.id}
                              value={money(l.amountMinor, l.currency)}
                              className="block"
                            />
                          ))}
                        </TableCell>
                        <TableCell>
                          <StatusBadge kind="payment" status={payment.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </PageSection>
        </div>
      )}
    </QueryState>
  );
}
