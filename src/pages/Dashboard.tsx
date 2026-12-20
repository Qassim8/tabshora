import { PageContainer } from "@/components/ui/page-container";
import { FaArrowTrendDown, FaArrowTrendUp, FaMinus } from "react-icons/fa6";
import { LuBookOpen, LuGraduationCap, LuWallet } from "react-icons/lu";
import { PageHeader } from "@/components/ui/page-header";
import DashboardStatsCard, {
  type StatInfo,
} from "../components/DashboardStatsCard";
import StudentStats from "../components/StudentStats";
import RecentActivity from "../components/RecentActivity";
import { QuickActionsBar } from "@/app/QuickActionsBar";
import { SetupChecklistCard } from "@/features/setup/components/SetupChecklistCard";
import { FamilySearch } from "@/features/families/components/FamilySearch";
import { DayCard } from "@/features/cash/components/DayCard";
import { OwnerHome } from "@/features/reports/components/OwnerHome";
import { useAppContext } from "@/stores/appContext";
import { usePermission } from "@/auth/usePermission";
import { useCurrencyVisibility } from "@/hooks/useCurrencyVisibility";
import { useModule } from "@/hooks/useModule";
import { formatMoney, money } from "@/shared/money";
import { QueryState } from "@/components/ui/query-state";
import { useDashboard, useMe } from "@/hooks/queries";
import { auditActionLabels } from "@/shared/labels";
import { relativeTimeAr } from "@/shared/dates";
import type { DashboardSummary } from "@/shared/schemas";

const Trend = ({
  change,
  suffix = "",
}: {
  change: number | null;
  suffix?: string;
}) => {
  if (change === null) return null;
  if (change === 0) {
    return (
      <div className="flex items-center gap-2 text-orange-500">
        <p>ثابت</p>
        <FaMinus />
      </div>
    );
  }
  const up = change > 0;
  return (
    <div
      className={`flex items-center gap-2 ${up ? "text-emerald-500" : "text-red-500"}`}
    >
      <p dir="ltr">
        {up ? "+" : ""}
        {change}
        {suffix}
      </p>
      {up ? <FaArrowTrendUp /> : <FaArrowTrendDown />}
    </div>
  );
};

type StatDef = StatInfo & { show: boolean };

const Dashboard = () => {
  const me = useMe();
  const dashboard = useDashboard();
  const hasYear = useAppContext((s) => s.academicYearId !== null);
  const name = me.data?.user.fullName;
  const canSections = usePermission("view", "academic");
  const canFees = usePermission("view", "fees");
  const feesOn = useModule("fees");
  // Who reads reports sees the management home (collected, arrears, each
  // branch's cash, oversight); the rest see the day card (DEC-031).
  const management = usePermission("view", "reports") && feesOn;
  // The collector who also reads reports keeps the day card first: the
  // management home is for the oversight holders (DEC-032).
  const oversight = usePermission("view", "oversight");
  const closer = usePermission("close", "cashboxes");
  const dayCard = !management || (!oversight && closer);
  const { isVisible } = useCurrencyVisibility();

  const statsOf = (d: DashboardSummary): StatDef[] => [
    {
      show: true,
      icon: <LuGraduationCap />,
      title: "إجمالي الطلاب",
      number: d.activeStudents,
      percent: <Trend change={d.newStudents} suffix=" جديد" />,
      iconColor: "text-emerald-600",
      iconBg: "bg-emerald-600/15",
    },
    {
      show: canSections,
      icon: <LuBookOpen />,
      title: "الشعب النشطة",
      number: d.activeSections,
      percent: null,
      iconColor: "text-blue-600",
      iconBg: "bg-blue-600/15",
    },
    ...d.collections
      .filter((c) => isVisible(c.currency))
      .map((c) => ({
        // The management home has the arrears card already.
        show: feesOn && canFees && !management,
        icon: <LuWallet />,
        title: "المتأخر",
        number: formatMoney(money(c.overdueMinor, c.currency)),
        // One click to who owes it (DEC-028).
        to: "/families?filter=overdue",
        percent: null,
        iconColor: "text-rose-600",
        iconBg: "bg-rose-600/15",
      })),
  ];

  return (
    <PageContainer>
      <PageHeader
        title={`مرحباً بك من جديد${name ? `، ${name}` : ""}`}
        description="آخر المستجدات في مدرستك للفرع والعام المحددين."
      />
      <SetupChecklistCard />
      {hasYear && feesOn && canFees && <FamilySearch />}
      <QuickActionsBar />
      {dayCard && <DayCard />}
      {management && <OwnerHome />}
      {hasYear && (
        <QueryState query={dashboard}>
          {(d) => {
            const stats = statsOf(d).filter((s) => s.show);
            return (
              <>
                <div className="grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 md:grid-cols-4">
                  {stats.map((s) => (
                    <DashboardStatsCard key={s.title} {...s} />
                  ))}
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2">
                  <StudentStats
                    data={d.enrollmentByMonth.map((m) => ({
                      month: m.month,
                      students: m.count,
                    }))}
                  />
                  {d.recentActivity.length > 0 && (
                    <RecentActivity
                      items={d.recentActivity.map((a) => ({
                        id: a.id,
                        name: `${a.actorName} ${auditActionLabels[a.action] ?? a.action}`,
                        time: relativeTimeAr(a.at),
                      }))}
                    />
                  )}
                </div>
              </>
            );
          }}
        </QueryState>
      )}
    </PageContainer>
  );
};

export default Dashboard;
