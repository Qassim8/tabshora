import { useNavigate } from "react-router";
import { ViewTabs } from "@/components/ui/view-tabs";

const TABS = [
  ["week", "الإيراد والمشتريات"],
  ["report", "التقرير"],
] as const;

/** The canteen's two views; the sidebar links to the same ones. */
export function CanteenTabs({ current }: { current: "week" | "report" }) {
  const navigate = useNavigate();
  return (
    <ViewTabs
      label="أقسام المقصف"
      tabs={TABS}
      value={current}
      onChange={(key) =>
        void navigate(key === "week" ? "/canteen" : "/canteen?tab=report")
      }
    />
  );
}
