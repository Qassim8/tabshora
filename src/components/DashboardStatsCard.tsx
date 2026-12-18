import type { ReactNode } from "react";
import { Link } from "react-router";

export type StatInfo = {
  icon: ReactNode;
  title: string;
  number: number | string;
  percent: ReactNode;
  iconColor: string;
  iconBg: string;
  /** Where the card leads (e.g. the overdue payers); a plain card without. */
  to?: string;
};

const DashboardStatsCard = ({
  icon,
  title,
  number,
  percent,
  iconColor,
  iconBg,
  to,
}: StatInfo) => {
  const body = (
    <>
      <div
        className={`h-10 w-10 ${iconColor} ${iconBg} flex items-center justify-center rounded-2xl text-lg`}
      >
        {icon}
      </div>
      <div className="mt-5 space-y-2">
        <p className="text-muted-foreground">{title}</p>
        <div className="flex items-end justify-between">
          <h2 className="text-3xl font-semibold">{number}</h2>
          <div className="text-sm">{percent}</div>
        </div>
      </div>
    </>
  );
  if (!to) return <div className="card-container p-5!">{body}</div>;
  return (
    <Link
      to={to}
      className="card-container block p-5! transition-colors hover:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {body}
    </Link>
  );
};

export default DashboardStatsCard;
