import { useState } from "react";
import { Link } from "react-router";
import { WalletIcon } from "lucide-react";
import { MoneyText } from "@/components/ui/money-text";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatCard } from "@/components/ui/stat-card";
import { usePermission } from "@/auth/usePermission";
import { useOwnerHome } from "@/hooks/queries";
import { ReceiptSheet } from "@/features/payments/components/ReceiptSheet";
import { relativeTimeAr } from "@/shared/dates";
import { money } from "@/shared/money";
import { oversightKindLabels } from "@/shared/reports";
import { expensesOfDay } from "../lib/reportTables";
import type { OversightEvent } from "@/shared/schemas";

function EventRow({
  e,
  onReceipt,
}: {
  e: OversightEvent;
  onReceipt: (id: string) => void;
}) {
  const body = (
    <>
      <span className="font-medium">
        {oversightKindLabels[e.kind]}
        {e.late && " (بعد يومه)"}
      </span>
      <span className="text-muted-foreground">
        {" "}
        — {e.title}
        {e.currency && e.amountMinor !== null && (
          <>
            {" "}
            <MoneyText value={money(e.amountMinor, e.currency)} />
          </>
        )}
      </span>
      <span className="block text-caption text-muted-foreground">
        {e.actorName} · {relativeTimeAr(e.at)}
        {e.reason ? ` · ${e.reason}` : ""}
      </span>
    </>
  );
  const cls =
    "block w-full rounded-lg p-2 text-start transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";
  return (
    <li>
      {e.link.paymentId ? (
        <button type="button" className={cls} onClick={() => onReceipt(e.link.paymentId ?? "")}>
          {body}
        </button>
      ) : e.link.expenseDate ? (
        <Link className={cls} to={expensesOfDay(e.link.expenseDate)}>
          {body}
        </Link>
      ) : (
        <div className="p-2">{body}</div>
      )}
    </li>
  );
}

/**
 * The owner's and the branch manager's home (DEC-031): what was collected
 * today and this month against what was due, the arrears with a link to who
 * owes, and the last five oversight events. No charts.
 */
export function OwnerHome() {
  const mayEvents = usePermission("view", "oversight");
  const home = useOwnerHome();
  const [receiptId, setReceiptId] = useState<string | null>(null);

  return (
    <QueryState query={home}>
      {(h) => (
        <>
          {h.collection.map((c) => {
            const left = c.dueMonthMinor - c.collectedMonthMinor;
            return (
              <div
                key={c.currency}
                className="grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3"
              >
                <StatCard
                  label="محصّل اليوم"
                  value={<MoneyText value={money(c.collectedTodayMinor, c.currency)} />}
                  icon={<WalletIcon />}
                />
                <StatCard
                  label="محصّل هذا الشهر"
                  value={<MoneyText value={money(c.collectedMonthMinor, c.currency)} />}
                  hint={
                    <>
                      من مستحق{" "}
                      <MoneyText value={money(c.dueMonthMinor, c.currency)} />
                      {left > 0 && (
                        <>
                          ، بقي{" "}
                          <MoneyText value={money(left, c.currency)} />
                        </>
                      )}
                    </>
                  }
                />
                <Link
                  to="/families?filter=overdue"
                  className="rounded-xl focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <StatCard
                    className="h-full transition-colors hover:border-primary/40"
                    label="المتأخر"
                    value={
                      <MoneyText
                        value={money(c.arrearsMinor, c.currency)}
                        className={c.arrearsMinor > 0 ? "text-destructive" : undefined}
                      />
                    }
                    hint="عرض من عليهم متأخرات"
                  />
                </Link>
              </div>
            );
          })}

          {mayEvents && (
            <PageSection
              title="آخر الإلغاءات والتصحيحات"
              actions={
                <Link
                  to="/reports"
                  className="text-small font-medium text-primary hover:underline"
                >
                  كل التقارير
                </Link>
              }
            >
              {h.events.length === 0 ? (
                <p className="text-muted-foreground">لا شيء يستدعي المراجعة.</p>
              ) : (
                <ul className="grid gap-1">
                  {h.events.map((e) => (
                    <EventRow key={e.id} e={e} onReceipt={setReceiptId} />
                  ))}
                </ul>
              )}
            </PageSection>
          )}
          {receiptId && (
            <ReceiptSheet
              paymentId={receiptId}
              onOpenChange={(o) => !o && setReceiptId(null)}
            />
          )}
        </>
      )}
    </QueryState>
  );
}
