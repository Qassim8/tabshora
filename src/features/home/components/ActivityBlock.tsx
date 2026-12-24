import { useState } from "react";
import { usePermission } from "@/auth/usePermission";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { ReceiptSheet } from "@/features/payments/components/ReceiptSheet";
import { useActivity } from "@/hooks/queries";
import { relativeTimeAr } from "@/shared/dates";
import { auditActionLabels } from "@/shared/labels";
import type { ActivityDashboard, Id } from "@/shared/schemas";
import { More, Nothing } from "./parts";

/**
 * The last operations: for who oversees the school, the cancellations and
 * corrections alone.
 */
export function ActivityBlock() {
  const oversees = usePermission("view", "oversight");
  const audits = usePermission("view", "audit_log");
  return oversees || audits ? <Activity oversees={oversees} /> : null;
}

function Activity({ oversees }: { oversees: boolean }) {
  const activity = useActivity();
  const mayOpen = usePermission("view", "payments");
  const [receiptId, setReceiptId] = useState<Id | null>(null);
  return (
    <PageSection
      title={oversees ? "آخر الإلغاءات والتصحيحات" : "آخر العمليات"}
      actions={oversees && <More to="/reports">كل التقارير</More>}
    >
      <QueryState
        query={activity}
        isEmpty={(a) => a.items.length === 0}
        empty={
          <Nothing>
            {oversees ? "لا شيء يستدعي المراجعة." : "لا عمليات بعد."}
          </Nothing>
        }
      >
        {(a) => (
          <ul className="grid gap-1">
            {a.items.map((e) => (
              <Row
                key={e.id}
                item={e}
                onReceipt={
                  mayOpen && e.entityType === "payment" ? setReceiptId : null
                }
              />
            ))}
          </ul>
        )}
      </QueryState>
      {receiptId && (
        <ReceiptSheet
          paymentId={receiptId}
          onOpenChange={(o) => !o && setReceiptId(null)}
        />
      )}
    </PageSection>
  );
}

function Row({
  item: e,
  onReceipt,
}: {
  item: ActivityDashboard["items"][number];
  onReceipt: ((id: Id) => void) | null;
}) {
  const body = (
    <>
      <span className="font-medium">
        {e.actorName} {auditActionLabels[e.action] ?? e.action}
      </span>
      <span className="block text-caption text-muted-foreground">
        {relativeTimeAr(e.at)}
        {e.reason ? ` · ${e.reason}` : ""}
      </span>
    </>
  );
  return (
    <li>
      {onReceipt ? (
        <button
          type="button"
          className="block w-full rounded-lg p-2 text-start transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          onClick={() => onReceipt(e.entityId)}
        >
          {body}
        </button>
      ) : (
        <div className="p-2">{body}</div>
      )}
    </li>
  );
}
