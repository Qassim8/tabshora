import type { ReactNode } from "react";
import { BarList } from "@/components/charts/BarList";
import { ColumnsChart } from "@/components/charts/ColumnsChart";
import { MoneyText } from "@/components/ui/money-text";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatCard } from "@/components/ui/stat-card";
import {
  ExpenseBars,
  MonthlyChart,
} from "@/features/accounting/components/OverviewCharts";
import { CanteenFigures } from "@/features/canteen/components/CanteenFigures";
import {
  useCanteenSummary,
  useFamilies,
  useMoneyDashboard,
} from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { useToday } from "@/hooks/useToday";
import { dayMonthAr, formatDateAr } from "@/shared/dates";
import { paymentMethodLabels } from "@/shared/labels";
import { fromMinor, money } from "@/shared/money";
import { reportPeriod } from "@/shared/reports";
import type { MoneyFigures } from "@/shared/schemas";
import { Cash, More, Nothing, Pair, TileLink, Tiles } from "./parts";
import { useSees } from "./useSees";

const LATE = "/families?filter=overdue";

/** One block per currency, never added together. */
function PerCurrency({
  children,
}: {
  children: (f: MoneyFigures, several: boolean, first: boolean) => ReactNode;
}) {
  const figures = useMoneyDashboard();
  return (
    <QueryState
      query={figures}
      isEmpty={(d) => d.currencies.length === 0}
      emptyText="لا فرع نشط لعرض أرقامه"
    >
      {(d) =>
        d.currencies.map((f, i) => (
          <div key={f.currency} className="contents">
            {children(f, d.currencies.length > 1, i === 0)}
          </div>
        ))
      }
    </QueryState>
  );
}

const named = (title: string, f: MoneyFigures, several: boolean) =>
  several ? `${title} (${f.currency})` : title;

const NetTile = ({ f }: { f: MoneyFigures }) => (
  <StatCard
    label="صافي الربح هذا الشهر"
    value={
      <MoneyText
        value={money(f.netMinor, f.currency)}
        className={f.netMinor < 0 ? "text-destructive" : undefined}
      />
    }
    hint="المحصّل ناقص المصروفات (أساس نقدي)"
  />
);

/** The owner's first look: what came in, what went out, what is left. */
export function ManagementTiles({ students }: { students: ReactNode }) {
  const books = useModule("cash");
  return (
    <PerCurrency>
      {(f, several, first) => (
        <Tiles label={named("أرقام الشهر", f, several)}>
          <StatCard
            label="محصّل هذا الشهر"
            value={<Cash minor={f.monthMinor} currency={f.currency} />}
            hint={
              <>
                في الأيام نفسها من الشهر الماضي:{" "}
                <Cash minor={f.lastMonthMinor} currency={f.currency} />
              </>
            }
          />
          {books ? (
            <>
              <StatCard
                label="مصروفات هذا الشهر"
                value={<Cash minor={f.spentMinor} currency={f.currency} />}
              />
              <NetTile f={f} />
            </>
          ) : (
            <LateTile f={f} />
          )}
          {first && students}
        </Tiles>
      )}
    </PerCurrency>
  );
}

const LateTile = ({ f }: { f: MoneyFigures }) => (
  <TileLink to={LATE}>
    <StatCard
      label="المتأخر"
      value={
        <MoneyText
          value={money(f.arrearsMinor, f.currency)}
          className={f.arrearsMinor > 0 ? "text-destructive" : undefined}
        />
      }
      hint="عرض من عليهم متأخرات"
    />
  </TileLink>
);

/** The collector's first look: today, the month against its dates, the late. */
export function FinanceTiles() {
  const books = useModule("cash");
  return (
    <PerCurrency>
      {(f, several) => (
        <Tiles label={named("أرقام التحصيل", f, several)}>
          <StatCard label="محصّل اليوم" value={<Cash minor={f.todayMinor} currency={f.currency} />} />
          <StatCard
            label="محصّل هذا الشهر"
            value={<Cash minor={f.monthMinor} currency={f.currency} />}
            hint={<>من مستحق <Cash minor={f.dueMinor} currency={f.currency} /></>}
          />
          <LateTile f={f} />
          {books && <NetTile f={f} />}
        </Tiles>
      )}
    </PerCurrency>
  );
}

/** What the month asked for, what it brought, and what is still late. */
function DueBlock({ f, several }: { f: MoneyFigures; several: boolean }) {
  const rows = [
    ["المستحق هذا الشهر", f.dueMinor],
    ["المحصّل هذا الشهر", f.monthMinor],
    ["المتأخر حتى اليوم", f.arrearsMinor],
  ] as const;
  return (
    <PageSection
      title={named("المحصّل مقابل المستحق", f, several)}
      actions={<More to="/families">تحصيل الرسوم</More>}
    >
      {rows.every(([, minor]) => minor <= 0) ? (
        <Nothing>لا مبالغ مستحقة ولا محصّلة هذا الشهر.</Nothing>
      ) : (
        <BarList
          parts={[{ color: "var(--chart-1)" }]}
          rows={rows.map(([label, minor]) => ({
            id: label,
            label,
            value: <Cash minor={minor} currency={f.currency} />,
            amounts: [minor],
          }))}
        />
      )}
    </PageSection>
  );
}

const ExpensesBlock = ({ f, several }: { f: MoneyFigures; several: boolean }) => (
  <PageSection
    title={named("مصروفات هذا الشهر", f, several)}
    actions={<More to="/accounting?tab=expenses">المصروفات</More>}
  >
    <ExpenseBars slices={f.expenses} currency={f.currency} />
  </PageSection>
);

export function ManagementCharts() {
  const books = useModule("cash");
  return (
    <PerCurrency>
      {(f, several) => (
        <>
          <PageSection
            title={named("المحصّل والمصروف شهرياً", f, several)}
            description="آخر 12 شهراً"
          >
            <MonthlyChart months={f.monthly} currency={f.currency} />
          </PageSection>
          <Pair>
            <DueBlock f={f} several={several} />
            {books && <ExpensesBlock f={f} several={several} />}
          </Pair>
        </>
      )}
    </PerCurrency>
  );
}

export function FinanceCharts() {
  const books = useModule("cash");
  return (
    <PerCurrency>
      {(f, several) => (
        <>
          <PageSection
            title={named("المحصّل يوماً بيوم", f, several)}
            description="آخر 14 يوماً"
          >
            <ColumnsChart
              caption="المحصّل يوماً بيوم"
              rowHeader="اليوم"
              series={[{ label: "المحصّل", color: "var(--chart-1)" }]}
              columns={f.daily.map((d) => ({
                id: d.date,
                label: dayMonthAr(d.date),
                title: formatDateAr(d.date),
                values: [d.amountMinor],
              }))}
              format={(minor) => <Cash minor={minor} currency={f.currency} />}
              toAxis={(minor) => Number(fromMinor(minor, f.currency))}
              emptyText="لم يُستلم شيء في هذه الأيام."
            />
          </PageSection>
          <Pair>
            <DueBlock f={f} several={several} />
            <PageSection
              title={named("طرق الدفع هذا الشهر", f, several)}
            >
              {f.methods.length === 0 ? (
                <Nothing>لم يُستلم شيء هذا الشهر.</Nothing>
              ) : (
                <BarList
                  parts={[{ color: "var(--chart-1)" }]}
                  rows={f.methods.map((m) => ({
                    id: m.method,
                    label: paymentMethodLabels[m.method],
                    value: <Cash minor={m.amountMinor} currency={f.currency} />,
                    amounts: [m.amountMinor],
                  }))}
                />
              )}
            </PageSection>
          </Pair>
          {books && <ExpensesBlock f={f} several={several} />}
        </>
      )}
    </PerCurrency>
  );
}

const LATE_SHOWN = 5;

/** The five who are late with the most; each name opens the payer's page. */
export function LateFamilies() {
  const sees = useSees("fees", "fees");
  const families = useFamilies(
    {
      filter: "overdue",
      sortBy: "overdue",
      sortDir: "desc",
      page: 1,
      pageSize: LATE_SHOWN,
    },
    { enabled: sees },
  );
  if (!sees) return null;
  return (
    <PageSection
      title="الأكثر تأخراً في السداد"
      actions={<More to={LATE}>كل المتأخرين</More>}
    >
      <QueryState
        query={families}
        isEmpty={(d) => d.items.length === 0}
        empty={<Nothing>لا متأخرات على أحد.</Nothing>}
      >
        {(d) => (
          <ul className="grid divide-y">
            {d.items.map((x) => (
              <li
                key={x.familyAccountId}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0"
              >
                <span className="grid">
                  <More to={`/families/${x.familyAccountId}`}>
                    {x.guardianName}
                  </More>
                  <span className="text-caption text-muted-foreground">
                    عدد الأبناء: {x.childrenCount}
                  </span>
                </span>
                <span className="grid text-end font-semibold text-destructive">
                  {x.summaries
                    .filter((s) => s.overdueMinor > 0)
                    .map((s) => (
                      <span key={s.currency}>
                        <Cash minor={s.overdueMinor} currency={s.currency} />
                      </span>
                    ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </PageSection>
  );
}

/** The canteen has its own account (DEC-049): shown beside, never added. */
export function CanteenBlock() {
  const sees = useSees("canteen", "canteen");
  return sees ? <CanteenMonth /> : null;
}

function CanteenMonth() {
  const { from, to } = reportPeriod("month", useToday());
  const summary = useCanteenSummary({ from, to });
  return (
    <PageSection
      bare
      title="المقصف هذا الشهر"
      description="حساب مستقل لا يدخل في صافي الربح أعلاه."
      actions={<More to="/canteen?tab=report">تقرير المقصف</More>}
    >
      <QueryState query={summary}>
        {(s) => s.totals.map((t) => <CanteenFigures key={t.currency} totals={t} />)}
      </QueryState>
    </PageSection>
  );
}
