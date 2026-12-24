import { useState } from "react";
import { useSearchParams } from "react-router";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PrinterIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { MoneyText } from "@/components/ui/money-text";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatCard } from "@/components/ui/stat-card";
import { ReportOutputSheet } from "@/features/reports/components/ReportOutputSheet";
import { ReportTableView } from "@/features/reports/components/ReportTableView";
import { summaryMessage } from "@/features/reports/lib/reportTables";
import {
  useBranches,
  useCanteenReport,
  useQueryScope,
  useSchoolSettings,
} from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import { useToday } from "@/hooks/useToday";
import {
  besidePeriod,
  CANTEEN_PERIODS,
  canteenPeriodLabels,
  canteenPeriodOf,
  canteenPeriodTitle,
  canteenStepOf,
  type CanteenPeriod,
} from "@/shared/canteen";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import { asOfOf } from "@/shared/reports";
import { IsoDate, type CanteenTotals, type Id } from "@/shared/schemas";
import { breakdownTables, purchaseTables } from "../lib/canteenTables";
import { CanteenTabs } from "./CanteenTabs";

const TITLE = "تقرير المقصف";

/**
 * «تقرير المقصف» (DEC-050): what a day, week, month, quarter or year took in
 * paper and coins, what was bought, and the profit; then the same figures
 * day by day (month by month for a quarter or a year) and the invoices. The
 * address holds the period: `p` its kind (the month when absent) and `on`
 * any day of it (today when absent).
 */
export function ReportView() {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const kind = CANTEEN_PERIODS.find((k) => k === params.get("p")) ?? "month";
  const asked = IsoDate.safeParse(params.get("on"));
  const on = asked.success ? asked.data : today;
  const period = canteenPeriodOf(kind, on);
  const isCurrent = canteenPeriodOf(kind, today).from === period.from;

  const report = useCanteenReport({ ...period, step: canteenStepOf(kind) });
  const { single } = useBranchMode();
  const { branchId } = useQueryScope();
  const branches = useBranches();
  const school = useSchoolSettings();
  const [printing, setPrinting] = useState(false);

  const nameOf = (id: Id) =>
    branches.data?.find((b) => b.id === id)?.name ?? "—";
  const show = (k: CanteenPeriod, day: IsoDate) =>
    setParams(
      canteenPeriodOf(k, day).from === canteenPeriodOf(k, today).from
        ? { tab: "report", p: k }
        : { tab: "report", p: k, on: day },
      { replace: true },
    );
  const next = besidePeriod(kind, on, "after");

  return (
    <PageContainer>
      <PageHeader
        title={TITLE}
        description="الإيراد بالورق والحديد، والمشتريات، وصافي الربح."
        actions={
          <Button
            disabled={!report.data || !school.data}
            onClick={() => setPrinting(true)}
          >
            <PrinterIcon aria-hidden />
            تصدير وطباعة
          </Button>
        }
      />
      <CanteenTabs current="report" />
      <div className="grid gap-3 rounded-xl border bg-card p-4">
        <div role="group" aria-label="الفترة" className="flex flex-wrap gap-2">
          {CANTEEN_PERIODS.map((k) => (
            <Button
              key={k}
              type="button"
              size="md"
              variant={k === kind ? "primary" : "outline"}
              aria-pressed={k === kind}
              // From an earlier year to its month, not back to this one.
              onClick={() => show(k, on > today ? today : on)}
            >
              {canteenPeriodLabels[k]}
            </Button>
          ))}
        </div>
        <nav
          aria-label="التنقل بين الفترات"
          className="flex flex-wrap items-center gap-3"
        >
          <IconButton
            variant="outline"
            label="الفترة السابقة"
            icon={<ChevronRightIcon />}
            onClick={() => show(kind, besidePeriod(kind, on, "before"))}
          />
          <span
            aria-live="polite"
            className="min-w-0 font-semibold max-sm:flex-1 max-sm:text-center"
          >
            {canteenPeriodTitle(kind, on)}
          </span>
          <IconButton
            variant="outline"
            label="الفترة التالية"
            icon={<ChevronLeftIcon />}
            disabled={canteenPeriodOf(kind, next).from > today}
            onClick={() => show(kind, next)}
          />
          {!isCurrent && (
            <Button
              variant="link"
              className="px-0"
              onClick={() => show(kind, today)}
            >
              العودة إلى الفترة الحالية
            </Button>
          )}
        </nav>
        {(kind === "month" || kind === "quarter" || kind === "year") && (
          <p className="text-small text-muted-foreground">
            من {formatDateAr(period.from)} إلى {formatDateAr(period.to)}
          </p>
        )}
      </div>

      <QueryState query={report}>
        {(r) => {
          const breakdown = breakdownTables(r);
          const invoices = purchaseTables(
            r,
            !single && branchId === null ? nameOf : null,
          );
          const context = {
            schoolName: school.data?.name ?? "",
            branchLabel: single
              ? (school.data?.name ?? "")
              : branchId === null
                ? "كل الفروع"
                : nameOf(branchId),
            from: r.from,
            to: r.to,
            asOf: asOfOf({ kind: "custom", from: r.from, to: r.to }, r.today),
            generatedOn: r.today,
          };
          return (
            <>
              {r.totals.map((t) => (
                <Figures key={t.currency} totals={t} />
              ))}
              {/* One day's breakdown would say the cards again. */}
              {kind !== "day" && (
                <PageSection
                  title={r.step === "month" ? "شهراً بشهر" : "يوماً بيوم"}
                  description={
                    r.step === "month"
                      ? "اضغط الشهر لترى أيامه."
                      : "اضغط اليوم لترى فواتيره."
                  }
                >
                  <div className="grid grid-cols-1 gap-5">
                    {breakdown.map((t) => (
                      <ReportTableView
                        key={t.id}
                        table={
                          breakdown.length > 1 ? t : { ...t, title: "" }
                        }
                        emptyText="لا شيء مسجَّل في هذه الفترة."
                      />
                    ))}
                  </div>
                </PageSection>
              )}
              {r.step === "day" && (
                <PageSection title="فواتير المشتريات">
                  {invoices.length === 0 ? (
                    <p className="text-small text-muted-foreground">
                      لا مشتريات مسجَّلة في هذه الفترة.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-5">
                      {invoices.map((t) => (
                        <ReportTableView
                          key={t.id}
                          table={
                            invoices.length > 1 ? t : { ...t, title: "" }
                          }
                        />
                      ))}
                    </div>
                  )}
                </PageSection>
              )}
              {printing && (
                <ReportOutputSheet
                  title={`${TITLE}: ${canteenPeriodTitle(kind, on)}`}
                  fileBase="تقرير-المقصف"
                  context={context}
                  tables={[...breakdown, ...invoices]}
                  whatsappText={summaryMessage(TITLE, context, breakdown)}
                  onOpenChange={setPrinting}
                />
              )}
            </>
          );
        }}
      </QueryState>
    </PageContainer>
  );
}

function Figures({ totals: t }: { totals: CanteenTotals }) {
  const m = (amountMinor: number) => (
    <MoneyText value={money(amountMinor, t.currency)} />
  );
  return (
    <section
      aria-label="أرقام الفترة"
      className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-5"
    >
      <StatCard label="الورق" value={m(t.paperMinor)} />
      <StatCard label="الحديد" value={m(t.coinsMinor)} />
      <StatCard
        label="إجمالي الإيراد"
        value={m(t.revenueMinor)}
        hint="الورق والحديد معاً"
      />
      <StatCard
        label="المشتريات"
        value={m(t.purchasesMinor)}
        hint={`عدد الفواتير: ${t.purchaseCount}`}
      />
      <StatCard
        label="صافي الربح"
        value={
          <MoneyText
            value={money(t.netMinor, t.currency)}
            className={t.netMinor < 0 ? "text-destructive" : undefined}
          />
        }
        hint="الإيراد ناقص المشتريات"
      />
    </section>
  );
}
