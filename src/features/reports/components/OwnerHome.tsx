import { useState } from "react";
import { Link } from "react-router";
import {
  AlertTriangleIcon,
  ChevronLeftIcon,
  LandmarkIcon,
  WalletIcon,
} from "lucide-react";
import { MoneyText } from "@/components/ui/money-text";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatCard } from "@/components/ui/stat-card";
import { usePermission } from "@/auth/usePermission";
import { useOwnerHome } from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { ReceiptSheet } from "@/features/payments/components/ReceiptSheet";
import { formatDateAr, relativeTimeAr } from "@/shared/dates";
import { cashAlerts } from "../lib/homeAlerts";
import { money } from "@/shared/money";
import { oversightKindLabels } from "@/shared/reports";
import type { HomeBranchCash, OversightEvent } from "@/shared/schemas";

function CashRow({ b, several }: { b: HomeBranchCash; several: boolean }) {
  const alerts = cashAlerts(b);
  const diff = b.lastDifferenceMinor;
  return (
    <li>
      <Link
        to={`/cash?box=${b.cashboxId}`}
        className="grid gap-1 rounded-lg p-2 transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <LandmarkIcon className="size-5 text-primary" aria-hidden />
          <span className="font-semibold">
            {several ? `صندوق ${b.branchName}` : "الصندوق"}
          </span>
          <span className="text-small text-muted-foreground">
            في الدرج:{" "}
            <MoneyText
              value={money(b.expectedMinor, b.currency)}
              className="text-lead font-bold text-foreground"
            />
          </span>
          <span className="text-small text-muted-foreground">
            {b.todayClosed ? "أُقفل اليوم" : "مفتوح اليوم"}
          </span>
          <ChevronLeftIcon className="ms-auto size-4 text-muted-foreground" aria-hidden />
        </span>
        {alerts.map((a) => (
          <span
            key={a}
            className="flex items-center gap-2 text-small font-medium text-destructive"
          >
            <AlertTriangleIcon className="size-4 shrink-0" aria-hidden />
            {a}
          </span>
        ))}
        {diff !== 0 && b.lastDifferenceDate && (
          <span className="text-small text-muted-foreground">
            آخر إقفال ({formatDateAr(b.lastDifferenceDate)}):{" "}
            {diff < 0 ? "عجز" : "زيادة"}{" "}
            <MoneyText
              value={money(Math.abs(diff), b.currency)}
              className={diff < 0 ? "font-semibold text-destructive" : "font-semibold"}
            />
          </span>
        )}
      </Link>
    </li>
  );
}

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
        {e.afterClosing && " (بعد الإقفال)"}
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
      ) : e.link.cashboxId ? (
        <Link
          className={cls}
          to={`/cash?box=${e.link.cashboxId}${e.link.date ? `&date=${e.link.date}` : ""}`}
        >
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
 * owes, each branch's cash with its warnings, and the last five oversight
 * events. No charts.
 */
export function OwnerHome() {
  const mayEvents = usePermission("view", "oversight");
  const cashOn = useModule("cash");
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

          {cashOn && h.cash.length > 0 && (
            <PageSection title={h.cash.length > 1 ? "نقدية الفروع" : "صندوق المدرسة"}>
              <ul className="grid gap-1">
                {h.cash.map((b) => (
                  <CashRow key={b.cashboxId} b={b} several={h.cash.length > 1} />
                ))}
              </ul>
            </PageSection>
          )}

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
