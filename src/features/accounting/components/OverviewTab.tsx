import { Link } from "react-router";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatCard } from "@/components/ui/stat-card";
import { PeriodPicker } from "@/features/reports/components/PeriodPicker";
import { CanteenFigures } from "@/features/canteen/components/CanteenFigures";
import { useReportPeriod } from "@/features/reports/hooks/useReportPeriod";
import {
  useAccountingOverview,
  useCanteenSummary,
  useCashOverview,
  usePeriodReport,
} from "@/hooks/queries";
import { usePermission } from "@/auth/usePermission";
import { useModule } from "@/hooks/useModule";
import { money } from "@/shared/money";
import { CASH_NET_NOTE } from "@/shared/reports";
import type { AccountingFigures } from "@/shared/schemas";
import { ExpenseBars, MonthlyChart } from "./OverviewCharts";

type Range = { from: string; to: string };

/**
 * «نظرة عامة»: the period's collected, spent and net; where the money is
 * now; what parents owe; twelve months side by side; and what was spent on.
 * One block per currency, never added together.
 */
export function OverviewTab() {
  const { picker, range, incomplete } = useReportPeriod();
  const overview = useAccountingOverview(range);
  const canteenOn = useModule("canteen");
  const seesCanteen = usePermission("view", "canteen");
  return (
    <>
      <PeriodPicker {...picker} />
      {incomplete && (
        <Notice tone="info">اختر تاريخ البداية والنهاية لعرض الأرقام.</Notice>
      )}
      {range && (
        <QueryState
          query={overview}
          isEmpty={(d) => d.currencies.length === 0}
          emptyText="لا فرع نشط لعرض أرقامه"
        >
          {(data) => (
            <>
              {data.currencies.map((f) => (
                <CurrencyBlock key={f.currency} figures={f} range={range} />
              ))}
              {canteenOn && seesCanteen && <Canteen range={range} />}
            </>
          )}
        </QueryState>
      )}
    </>
  );
}

function CurrencyBlock({
  figures: f,
  range,
}: {
  figures: AccountingFigures;
  range: Range;
}) {
  const feesOn = useModule("fees");
  const drawers = useCashOverview();
  const m = (amountMinor: number) => (
    <MoneyText value={money(amountMinor, f.currency)} />
  );
  const inDrawer = (drawers.data ?? [])
    .filter((b) => b.currency === f.currency)
    .reduce((s, b) => s + b.expectedMinor, 0);
  return (
    <>
      <section aria-label="أداء الفترة" className="grid gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label="المحصّل من الرسوم"
            value={m(f.collectedMinor)}
            hint="بعد الإلغاءات والاستردادات"
          />
          <StatCard
            label="المصروفات"
            value={m(f.spentMinor)}
            hint="بعد الإلغاءات"
          />
          <StatCard
            label="الصافي على أساس نقدي"
            value={m(f.netMinor)}
            hint="المحصّل ناقص المصروفات"
          />
        </div>
        <p className="text-small text-muted-foreground">{CASH_NET_NOTE}</p>
      </section>

      <PageSection
        title="أين المال الآن"
        description="حتى اليوم، مهما كانت الفترة المختارة."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label="نقد في الصندوق"
            loading={drawers.isPending}
            value={drawers.isError ? "تعذّر العرض" : m(inDrawer)}
            hint="المتوقع في الصندوق اليوم"
          />
          <StatCard
            label="البنك والتحويلات"
            value={m(f.bankMinor)}
            hint="ما وصل بغير النقد ناقص ما صُرف منه"
          />
          <StatCard
            label="المُسلَّم للإدارة"
            value={m(f.handedOverMinor)}
            hint="مجموع ما سُلّم عند إقفال الأيام"
          />
        </div>
      </PageSection>

      {feesOn && <ParentsDue currency={f.currency} range={range} />}

      <PageSection
        title="المحصّل والمصروف شهرياً"
        description="آخر 12 شهراً حتى نهاية الفترة."
      >
        <MonthlyChart months={f.monthly} currency={f.currency} />
      </PageSection>

      <PageSection
        title="المصروفات حسب التصنيف"
        description="في الفترة المختارة."
      >
        <ExpenseBars slices={f.expenses} currency={f.currency} />
      </PageSection>
    </>
  );
}

/** The canteen's own figures, beside the school's and never in them (DEC-049). */
function Canteen({ range }: { range: Range }) {
  const summary = useCanteenSummary(range);
  return (
    <PageSection
      title="المقصف"
      description="حساب مستقل في الفترة المختارة؛ لا يدخل في أرقام المدرسة أعلاه."
      actions={
        <Link
          to="/canteen"
          className="inline-flex h-11 items-center text-small font-medium text-primary hover:underline sm:h-9"
        >
          صفحة المقصف
        </Link>
      }
    >
      <QueryState query={summary}>
        {(s) => (
          <div className="grid gap-3">
            {s.totals.map((t) => (
              <CanteenFigures key={t.currency} totals={t} />
            ))}
          </div>
        )}
      </QueryState>
    </PageSection>
  );
}

/** Due by the payment dates, collected and late: the report's own figures. */
function ParentsDue({ currency, range }: { currency: string; range: Range }) {
  const report = usePeriodReport(range);
  return (
    <PageSection
      title="ما على أولياء الأمور"
      description="المستحق في الفترة من مواعيد الدفع، والمتأخر حتى نهايتها."
      actions={
        <Link
          to="/families"
          className="inline-flex h-11 items-center text-small font-medium text-primary hover:underline sm:h-9"
        >
          تحصيل الرسوم
        </Link>
      }
    >
      <QueryState query={report}>
        {(r) => {
          const t = r.collection.totals.find((x) => x.currency === currency);
          const cards = [
            ["المستحق", t?.dueMinor ?? 0],
            ["المحصّل", t?.collectedMinor ?? 0],
            ["المتأخر", t?.arrearsMinor ?? 0],
          ] as const;
          return (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {cards.map(([label, amount]) => (
                <StatCard
                  key={label}
                  label={label}
                  value={<MoneyText value={money(amount, currency)} />}
                />
              ))}
            </div>
          );
        }}
      </QueryState>
    </PageSection>
  );
}
