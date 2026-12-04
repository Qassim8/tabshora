import type { ReactNode } from "react";

export type StatInfo = {
  icon: ReactNode;
  title: string;
  number: number | string;
  percent: ReactNode;
  iconColor: string;
  iconBg: string;
};

const DashboardStatsCard = ({
  icon,
  title,
  number,
  percent,
  iconColor,
  iconBg,
}: StatInfo) => {
  return (
    <div className="card-container p-5!">
      <div
        className={`h-10 w-10 ${iconColor} ${iconBg} flex items-center justify-center rounded-2xl text-lg`}
      >
        {icon}
      </div>
      <div className="mt-5 space-y-2">
        <p className="text-slate-500">{title}</p>
        <div className="flex items-end justify-between">
          <h2 className="text-3xl font-semibold">{number}</h2>
          <div className="text-sm">{percent}</div>
        </div>
      </div>
    </div>
  );
};

export default DashboardStatsCard;
