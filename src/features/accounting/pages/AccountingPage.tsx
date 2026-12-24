import { useSearchParams } from "react-router";
import { usePermission } from "@/auth/usePermission";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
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
 * «المحاسبة» (DEC-048): the owner's and the accountant's page, in three
 * views the sidebar also links to (`?tab=`). The period in the address
 * stays when moving between them. Collecting fees keeps its own pages.
 */
export default function AccountingPage() {
  const [params, setParams] = useSearchParams();
  const seesExpenses = usePermission("view", "expenses");
  const tabs = TABS.filter(([key]) => key !== "expenses" || seesExpenses);
  const tab: Tab =
    tabs.find(([key]) => key === params.get("tab"))?.[0] ?? "overview";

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
      <PageHeader title="المحاسبة" description={DESCRIPTIONS[tab]} />
      <div className="max-w-full overflow-x-auto">
        <div
          role="tablist"
          aria-label="أقسام المحاسبة"
          className="flex w-fit gap-1 rounded-lg bg-muted p-1"
        >
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={key === tab}
              onClick={() => open(key)}
              className={
                key === tab
                  ? "h-11 rounded-md bg-background px-4 text-sm font-semibold whitespace-nowrap shadow-sm sm:h-9 sm:px-5"
                  : "h-11 rounded-md px-4 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground sm:h-9 sm:px-5"
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {tab === "overview" && <OverviewTab />}
      {tab === "expenses" && <ExpensesTab />}
      {tab === "journal" && <JournalTab />}
    </PageContainer>
  );
}
