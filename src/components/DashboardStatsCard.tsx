import type { StatInfo } from "../pages/Dashboard";

const DashboardStatsCard = ({
  icon,
  title,
  number,
  percent,
  iconColor,
  iconBg,
}: StatInfo) => {
  return (
    <div className="p-5! card-container">
      <div
        className={`w-10 h-10 ${iconColor} ${iconBg} text-lg flex justify-center items-center rounded-2xl`}
      >
        {icon}
      </div>
      <div className="mt-5 space-y-2">
        <p className="text-slate-500">{title}</p>
        <div className="flex justify-between items-end">
          <h2 className="font-semibold text-3xl">{number}</h2>
          <div className="text-sm">{percent}</div>
        </div>
      </div>
    </div>
  );
};

export default DashboardStatsCard;
