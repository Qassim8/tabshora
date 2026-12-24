import { useNavigate } from "react-router";
import { ViewTabs } from "@/components/ui/view-tabs";

const TABS = [
  ["day", "التسجيل اليومي"],
  ["report", "سجل الغياب"],
] as const;

export function AttendanceTabs({ current }: { current: "day" | "report" }) {
  const navigate = useNavigate();
  return (
    <ViewTabs
      label="أقسام الحضور"
      tabs={TABS}
      value={current}
      onChange={(key) =>
        void navigate(key === "day" ? "/attendance" : "/attendance?tab=report")
      }
    />
  );
}
