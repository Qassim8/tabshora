import { useState } from "react";
import { FilterSelect } from "@/components/ui/filter-select";
import { MoneyText } from "@/components/ui/money-text";
import { QueryState } from "@/components/ui/query-state";
import { useDiscountReport, useOversightReport } from "@/hooks/queries";
import { ReceiptSheet } from "@/features/payments/components/ReceiptSheet";
import { formatMoney, money } from "@/shared/money";
import { oversightKindLabels } from "@/shared/reports";
import type { DiscountReport, OversightReport } from "@/shared/schemas";
import {
  discountTables,
  oversightTables,
  withoutBranchColumn,
  type ReportTable,
} from "../lib/reportTables";
import { useBranchMode } from "@/hooks/useBranchMode";
import { ReportOutputSheet } from "./ReportOutputSheet";
import { ReportSection } from "./ReportSection";
import { ReportTableView } from "./ReportTableView";

type Range = { from: string; to: string };
type Which = "discounts" | "oversight";

const TITLES: Record<Which, { title: string; file: string }> = {
  discounts: { title: "تقرير الخصومات", file: "تقرير-الخصومات" },
  oversight: { title: "الإلغاءات والتصحيحات", file: "تقرير-الإلغاءات-والتصحيحات" },
};

/** The largest discount of each currency, in one sentence. */
function BiggestDiscount({ report }: { report: DiscountReport }) {
  const currencies = [...new Set(report.rows.map((r) => r.currency))].sort();
  if (currencies.length === 0) return null;
  return (
    <div className="grid gap-1 rounded-lg bg-muted/50 p-3">
      {currencies.map((currency) => {
        const top = report.rows
          .filter((r) => r.currency === currency)
          .reduce((a, b) => (b.amountMinor > a.amountMinor ? b : a));
        return (
          <p key={currency}>
            أكبر خصم:{" "}
            <MoneyText
              value={money(top.amountMinor, currency)}
              className="font-semibold"
            />{" "}
            لـ{top.studentName || top.payerName}، منحه{" "}
            <strong>{top.grantedByName}</strong> ({top.percentOfFees}% من الرسوم).
          </p>
        );
      })}
    </div>
  );
}

const discountMessage = (r: DiscountReport) => {
  const lines = [
    `${TITLES.discounts.title} — ${r.context.schoolName}`,
    `${r.context.branchLabel}: ${r.context.from} → ${r.context.to}`,
    `عدد الخصومات: ${r.rows.length}`,
  ];
  for (const g of r.byGrantor)
    lines.push(
      `${g.label}: ${g.count} بمجموع ${formatMoney(money(g.totalMinor, g.currency))}`,
    );
  return lines.join("\n");
};

const oversightMessage = (r: OversightReport) => {
  const lines = [
    `${TITLES.oversight.title} — ${r.context.schoolName}`,
    `${r.context.branchLabel}: ${r.context.from} → ${r.context.to}`,
  ];
  if (r.counts.length === 0) lines.push("لا إلغاءات ولا تصحيحات في الفترة.");
  for (const c of r.counts) lines.push(`${oversightKindLabels[c.kind]}: ${c.count}`);
  return lines.join("\n");
};

/**
 * The owner's oversight (DEC-031): every discount of the period with who
 * granted it, and every cancellation, refund, back-dated receipt, reopened
 * day and cash difference, filtered by person. Each line leads to its
 * family or receipt.
 */
export function OversightReports({ range }: { range: Range | null }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [output, setOutput] = useState<Which | null>(null);
  const { single } = useBranchMode();
  const shown = (t: ReportTable[]) => (single ? withoutBranchColumn(t) : t);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const discounts = useDiscountReport(range, userId);
  const oversight = useOversightReport(range, userId);

  const people = [
    ...new Map(
      [...(discounts.data?.people ?? []), ...(oversight.data?.people ?? [])].map(
        (p) => [p.id, p.fullName] as const,
      ),
    ),
  ].map(([value, label]) => ({ value, label }));

  return (
    <>
      <div className="grid gap-2 rounded-xl border bg-card p-4 sm:flex sm:items-center sm:gap-4">
        <div className="grid flex-1 gap-0.5">
          <h2 className="text-title font-semibold">الرقابة</h2>
          <p className="text-small text-muted-foreground">
            الخصومات والإلغاءات والتصحيحات في الفترة، ومن قام بها.
          </p>
        </div>
        <FilterSelect
          label="الشخص"
          allLabel="كل الأشخاص"
          value={userId}
          onChange={setUserId}
          options={people}
          className="sm:w-56"
        />
      </div>

      <QueryState query={discounts}>
        {(r) => {
          const tables = shown(discountTables(r));
          return (
            <ReportSection
              title={TITLES.discounts.title}
              description="كل خصم مُنح في الفترة: لمن، ومن منحه، وسببه."
              onOutput={() => setOutput("discounts")}
            >
              <div className="grid grid-cols-1 gap-5">
                <BiggestDiscount report={r} />
                {tables.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-muted-foreground">
                    لا خصومات في هذه الفترة.
                  </p>
                ) : (
                  tables.map((t) => <ReportTableView key={t.id} table={t} />)
                )}
              </div>
              {output === "discounts" && (
                <ReportOutputSheet
                  title={TITLES.discounts.title}
                  fileBase={TITLES.discounts.file}
                  context={r.context}
                  tables={tables}
                  whatsappText={discountMessage(r)}
                  onOpenChange={(o) => !o && setOutput(null)}
                />
              )}
            </ReportSection>
          );
        }}
      </QueryState>

      <QueryState query={oversight}>
        {(r) => {
          const tables: ReportTable[] = shown(oversightTables(r));
          return (
            <ReportSection
              title={TITLES.oversight.title}
              description="إلغاء الإيصالات والاستردادات والتواريخ السابقة وإعادة فتح الأيام وفروق الصندوق والمصروفات الملغاة."
              onOutput={() => setOutput("oversight")}
            >
              <div className="grid gap-4">
                {r.counts.length > 0 && (
                  <ul className="flex flex-wrap gap-2" aria-label="ملخص">
                    {r.counts.map((c) => (
                      <li
                        key={c.kind}
                        className="rounded-full border bg-muted/50 px-3 py-1 text-small"
                      >
                        {oversightKindLabels[c.kind]}:{" "}
                        <strong className="tabular">{c.count}</strong>
                      </li>
                    ))}
                  </ul>
                )}
                {tables.map((t) => (
                  <ReportTableView
                    key={t.id}
                    table={{ ...t, title: "" }}
                    onOpenReceipt={setReceiptId}
                    emptyText="لا إلغاءات ولا تصحيحات في هذه الفترة."
                  />
                ))}
              </div>
              {output === "oversight" && (
                <ReportOutputSheet
                  title={TITLES.oversight.title}
                  fileBase={TITLES.oversight.file}
                  context={r.context}
                  tables={tables}
                  whatsappText={oversightMessage(r)}
                  onOpenChange={(o) => !o && setOutput(null)}
                />
              )}
            </ReportSection>
          );
        }}
      </QueryState>
      {receiptId && (
        <ReceiptSheet
          paymentId={receiptId}
          onOpenChange={(o) => !o && setReceiptId(null)}
        />
      )}
    </>
  );
}
