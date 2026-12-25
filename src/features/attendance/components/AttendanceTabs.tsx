import { useNavigate } from "react-router";
import { ViewTabs } from "@/components/ui/view-tabs";

const TABS = [
  ["day", "التسجيل اليومي"],
  ["calendar", "التقويم"],
  ["follow", "متابعة الغياب"],
  ["section", "كشف الشعبة"],
  ["report", "سجل الغياب"],
] as const;

export function AttendanceTabs({
  current,
}: {
  current: (typeof TABS)[number][0];
}) {
  const navigate = useNavigate();
  return (
    <ViewTabs
      label="أقسام الحضور"
      tabs={TABS}
      value={current}
      onChange={(key) =>
        void navigate(key === "day" ? "/attendance" : `/attendance?tab=${key}`)
      }
    />
  );
}
