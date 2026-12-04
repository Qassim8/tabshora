import type React from "react";
import { FaArrowTrendDown, FaArrowTrendUp, FaMinus } from "react-icons/fa6";
import {
  LuBookOpen,
  LuCalendarCheck,
  LuGraduationCap,
  LuUsers,
} from "react-icons/lu";
import DashboardStatsCard from "../components/DashboardStatsCard";
import AttendestStats from "../components/AttendanceStats";
import StudentStats from "../components/StudentStats";
import RecentActivity from "../components/RecentActivity";
import UpcomingEvents from "../components/UpcomingEvents";

export interface StatInfo {
  icon: React.ReactNode | string;
  title: string;
  number: number | string;
  percent: React.ReactNode | string;
  iconColor: string;
  iconBg: string;
}
const Dashboard = () => {
  const dashboardStats: StatInfo[] = [
    {
      icon: <LuGraduationCap />,
      title: "اجمالي الطلاب",
      number: 280,
      percent: (
        <div className="flex items-center gap-2 text-emerald-500">
          <p>+10%</p>
          <FaArrowTrendUp />
        </div>
      ),
      iconColor: "text-emerald-600",
      iconBg: "bg-emerald-600/15",
    },
    {
      icon: <LuUsers />,
      title: "اجمالي المدرسين",
      number: 31,
      percent: (
        <div className="flex items-center gap-2 text-emerald-500">
          <p>+3.32%</p>
          <FaArrowTrendUp />
        </div>
      ),
      iconColor: "text-orange-600",
      iconBg: "bg-orange-600/15",
    },
    {
      icon: <LuBookOpen />,
      title: "الصفوف النشطة",
      number: 28,
      percent: (
        <div className="flex items-center gap-2 text-orange-500">
          <p>ثابت</p>
          <p>0.0%</p>
          <FaMinus />
        </div>
      ),
      iconColor: "text-blue-600",
      iconBg: "bg-blue-600/15",
    },
    {
      icon: <LuCalendarCheck />,
      title: "متوسط الحضور",
      number: "97.4 %",
      percent: (
        <div className="flex items-center gap-2 text-red-500">
          <p>-6%</p>
          <FaArrowTrendDown />
        </div>
      ),
      iconColor: "text-violet-600",
      iconBg: "bg-violet-600/15",
    },
  ];

  return (
    <main className="container">
      <div className="mt-5">
        <h2 className="text-2xl font-bold">
          مرحباً بك من جديد, أ. فاطمة الصادق
        </h2>
        <p className="text-slate-500">هنا اخر المستجدات والاحداث في مدرستك</p>
      </div>
      <div className="grid grid-cols-2 gap-5 pt-10 md:grid-cols-4">
        {dashboardStats.map(
          ({ icon, title, number, percent, iconColor, iconBg }) => (
            <DashboardStatsCard
              key={title}
              icon={icon}
              title={title}
              number={number}
              percent={percent}
              iconColor={iconColor}
              iconBg={iconBg}
            />
          ),
        )}
      </div>
      <div className="z-10 grid grid-cols-6 gap-5 py-10">
        <div className="col-span-4">
          <AttendestStats />
        </div>

        <div className="col-span-2">
          <StudentStats />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-5 pb-10">
        <div className="">
          <RecentActivity />
        </div>

        <div className="">
          <UpcomingEvents />
        </div>
      </div>
    </main>
  );
};

export default Dashboard;
