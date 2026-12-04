import { FaArrowTrendDown, FaArrowTrendUp, FaMinus } from "react-icons/fa6";
import {
  LuBookOpen,
  LuCalendarCheck,
  LuGraduationCap,
  LuUsers,
} from "react-icons/lu";
import DashboardStatsCard, {
  type StatInfo,
} from "../components/DashboardStatsCard";
import AttendestStats from "../components/AttendanceStats";
import StudentStats from "../components/StudentStats";
import RecentActivity from "../components/RecentActivity";
import UpcomingEvents from "../components/UpcomingEvents";
import { QueryState } from "@/components/ui/query-state";
import { useDashboard, useMe } from "@/hooks/queries";
import { auditActionLabels } from "@/shared/labels";
import { relativeTimeAr, weekdayAr } from "@/shared/dates";
import type { DashboardSummary } from "@/shared/schemas";

/** Recorded school days shown in the attendance chart. */
const CHART_DAYS = 5;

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

const statsOf = (d: DashboardSummary): StatInfo[] => [
  {
    icon: <LuGraduationCap />,
    title: "اجمالي الطلاب",
    number: d.activeStudents,
    percent: <Trend change={d.newStudents} suffix=" جديد" />,
    iconColor: "text-emerald-600",
    iconBg: "bg-emerald-600/15",
  },
  {
    icon: <LuUsers />,
    title: "اجمالي المدرسين",
    number: d.teachers,
    percent: null,
    iconColor: "text-orange-600",
    iconBg: "bg-orange-600/15",
  },
  {
    icon: <LuBookOpen />,
    title: "الصفوف النشطة",
    number: d.activeSections,
    percent: null,
    iconColor: "text-blue-600",
    iconBg: "bg-blue-600/15",
  },
  {
    icon: <LuCalendarCheck />,
    title: "الحضور (آخر يوم)",
    number:
      d.lastDayAttendanceRate === null ? "—" : `${d.lastDayAttendanceRate} %`,
    percent: <Trend change={d.attendanceRateChange} suffix="%" />,
    iconColor: "text-violet-600",
    iconBg: "bg-violet-600/15",
  },
];

const Dashboard = () => {
  const me = useMe();
  const dashboard = useDashboard();
  const name = me.data?.user.fullName;

  return (
    <main className="container">
      <div className="mt-5">
        <h2 className="text-2xl font-bold">
          مرحباً بك من جديد{name ? `، ${name}` : ""}
        </h2>
        <p className="text-slate-500">هنا اخر المستجدات والاحداث في مدرستك</p>
      </div>
      <QueryState query={dashboard}>
        {(d) => (
          <>
            <div className="grid grid-cols-2 gap-5 pt-10 md:grid-cols-4">
              {statsOf(d).map((s) => (
                <DashboardStatsCard key={s.title} {...s} />
              ))}
            </div>
            <div className="z-10 grid grid-cols-6 gap-5 py-10">
              <div className="col-span-4">
                <AttendestStats
                  data={d.attendanceByDay.slice(-CHART_DAYS).map((day) => ({
                    day: weekdayAr(day.date),
                    attendance: day.present + day.late,
                    absent: day.absent + day.excused,
                  }))}
                />
              </div>

              <div className="col-span-2">
                <StudentStats
                  data={d.enrollmentByMonth.map((m) => ({
                    month: m.month,
                    students: m.count,
                  }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-5 pb-10">
              <div className="">
                <RecentActivity
                  items={d.recentActivity.map((a) => ({
                    id: a.id,
                    name: `${a.actorName} ${auditActionLabels[a.action] ?? a.action}`,
                    time: relativeTimeAr(a.at),
                  }))}
                />
              </div>

              <div className="">
                <UpcomingEvents />
              </div>
            </div>
          </>
        )}
      </QueryState>
    </main>
  );
};

export default Dashboard;
