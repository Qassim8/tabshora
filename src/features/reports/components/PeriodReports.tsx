import { useState } from "react";
import { QueryState } from "@/components/ui/query-state";
import { useModule } from "@/hooks/useModule";
import { useBranchMode } from "@/hooks/useBranchMode";
import { usePeriodReport } from "@/hooks/queries";
import { CASH_NET_NOTE } from "@/shared/reports";
import type { PeriodReport } from "@/shared/schemas";
import {
  collectionTables,
  expenseTables,
  netTables,
  summaryMessage,
  withoutBranchColumn,
  type ReportTable,
} from "../lib/reportTables";
import { ReportOutputSheet } from "./ReportOutputSheet";
import { ReportSection } from "./ReportSection";
import { ReportTableView } from "./ReportTableView";

type Range = { from: string; to: string };
type Kind = "collection" | "expenses" | "net";

const TITLES: Record<Kind, { title: string; file: string }> = {
  collection: { title: "المحصّل مقابل المستحق", file: "تقرير-المحصل-مقابل-المستحق" },
  expenses: { title: "المصروفات حسب التصنيف", file: "تقرير-المصروفات" },
  net: { title: "صافي الربح على أساس نقدي", file: "تقرير-الصافي-النقدي" },
};

const rawTablesOf = (kind: Kind, r: PeriodReport): ReportTable[] =>
  kind === "collection"
    ? collectionTables(r)
    : kind === "expenses"
      ? expenseTables(r)
      : netTables(r, CASH_NET_NOTE);

/**
 * The three financial reports of the period: collected against due, the
 * expenses by category and the cash-basis net. They share one request.
 */
export function PeriodReports({ range }: { range: Range | null }) {
  const cashOn = useModule("cash");
  const report = usePeriodReport(range);
  const [output, setOutput] = useState<Kind | null>(null);
  const { single } = useBranchMode();
  const tablesOf = (kind: Kind, r: PeriodReport) =>
    single ? withoutBranchColumn(rawTablesOf(kind, r)) : rawTablesOf(kind, r);

  return (
    <QueryState query={report}>
      {(r) => {
        const kinds: Kind[] = cashOn
          ? ["collection", "expenses", "net"]
          : ["collection"];
        return (
          <>
            {kinds.map((kind) => {
              const tables = tablesOf(kind, r);
              return (
                <ReportSection
                  key={kind}
                  title={TITLES[kind].title}
                  description={
                    kind === "collection"
                      ? "المستحق من مواعيد الدفع، والمحصّل بتاريخ الدفعة."
                      : undefined
                  }
                  onOutput={() => setOutput(kind)}
                >
                  <div className="grid grid-cols-1 gap-5">
                    {tables.length === 0 ? (
                      <p className="rounded-lg border border-dashed p-4 text-muted-foreground">
                        لا شيء في هذه الفترة.
                      </p>
                    ) : (
                      tables.map((t) => <ReportTableView key={t.id} table={t} />)
                    )}
                  </div>
                </ReportSection>
              );
            })}
            {output && (
              <ReportOutputSheet
                title={TITLES[output].title}
                fileBase={TITLES[output].file}
                context={r.context}
                tables={tablesOf(output, r)}
                whatsappText={summaryMessage(
                  TITLES[output].title,
                  r.context,
                  tablesOf(output, r),
                )}
                onOpenChange={(o) => !o && setOutput(null)}
              />
            )}
          </>
        );
      }}
    </QueryState>
  );
}
