import { useSearchParams } from "react-router";
import { usePermission } from "@/auth/usePermission";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { ViewTabs } from "@/components/ui/view-tabs";
import { ExpensesTab } from "../components/ExpensesTab";
import { JournalTab } from "../components/JournalTab";
import { OverviewTab } from "../components/OverviewTab";

const TABS = [
  ["overview", "نظرة عامة"],
  ["expenses", "المصروفات"],
  ["journal", "القيود اليومية"],
] as const;
type Tab = (typeof TABS)[number][0];

const DESCRIPTIONS: Record<Tab, string> = {
  overview: "ما دخل وما خرج والصافي، وأين المال الآن.",
  expenses: "كل المصروفات مع مجموع الفترة وتصنيفاتها.",
  journal:
    "كل مبلغ دخل أو خرج، مديناً ودائناً. يُكتب وحده من الإيصالات والمصروفات.",
};

/**
 * «المحاسبة» (DEC-048): the school's books in three views the sidebar also
 * links to (`?tab=`). Whoever only records expenses sees them alone, as
 * «المصروفات» (DEC-050). The period in the address stays when moving
 * between the views. Collecting fees keeps its own pages.
 */
export default function AccountingPage() {
  const [params, setParams] = useSearchParams();
  const oversees = usePermission("view", "oversight");
  const tabs = TABS.filter(([key]) => key === "expenses" || oversees);
  const tab: Tab =
    tabs.find(([key]) => key === params.get("tab"))?.[0] ??
    tabs[0]?.[0] ??
    "expenses";

  const open = (key: Tab) =>
    setParams((prev) => {
      const next = new URLSearchParams();
      for (const k of ["p", "from", "to"]) {
        const v = prev.get(k);
        if (v) next.set(k, v);
      }
      if (key !== "overview") next.set("tab", key);
      return next;
    });

  return (
    <PageContainer>
      <PageHeader
        title={oversees ? "المحاسبة" : "المصروفات"}
        description={DESCRIPTIONS[tab]}
      />
      <ViewTabs
        label="أقسام المحاسبة"
        tabs={tabs}
        value={tab}
        onChange={open}
      />
      {tab === "overview" && <OverviewTab />}
      {tab === "expenses" && <ExpensesTab />}
      {tab === "journal" && <JournalTab />}
    </PageContainer>
  );
}
