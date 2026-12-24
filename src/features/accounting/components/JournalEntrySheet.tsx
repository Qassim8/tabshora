import { useState } from "react";
import { ReceiptIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { KeyValueList } from "@/components/ui/key-value-list";
import { MoneyText } from "@/components/ui/money-text";
import { SheetPanel } from "@/components/ui/sheet";
import { ReceiptSheet } from "@/features/payments/components/ReceiptSheet";
import { useJournal } from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { formatDateAr } from "@/shared/dates";
import { journalEntryTypeLabels, paymentMethodLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import type { JournalEntry } from "@/shared/schemas";

/** One entry: its two sides, where it came from, and what undid it or it undid. */
export function JournalEntrySheet({
  entry: e,
  onShow,
  onOpenChange,
}: {
  entry: JournalEntry;
  onShow: (entry: JournalEntry) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const [receipt, setReceipt] = useState(false);
  const paymentsOn = useModule("fees");
  const seesPayments = usePermission("view", "payments");
  const siblings = useJournal(
    e.sourceId ? { sourceId: e.sourceId, pageSize: 50 } : null,
  );
  const related = (siblings.data?.items ?? []).filter(
    (x) => x.id !== e.id && x.sourceId === e.sourceId,
  );
  const amount = <MoneyText value={money(e.amountMinor, e.currency)} />;

  // One panel at a time: the receipt takes this one's place, then it returns.
  if (receipt && e.paymentId)
    return (
      <ReceiptSheet
        paymentId={e.paymentId}
        onOpenChange={(o) => !o && setReceipt(false)}
      />
    );

  return (
    <SheetPanel
      open
      onOpenChange={onOpenChange}
      title={journalEntryTypeLabels[e.type]}
      description={e.description}
    >
      <div className="grid grid-cols-1 gap-5">
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full">
            <caption className="sr-only">طرفا القيد</caption>
            <thead>
              <tr className="border-b bg-muted/60 text-small text-muted-foreground">
                <th scope="col" className="p-3 text-start font-medium">
                  الحساب
                </th>
                <th scope="col" className="p-3 text-end font-medium">
                  مدين
                </th>
                <th scope="col" className="p-3 text-end font-medium">
                  دائن
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b">
                <th scope="row" className="p-3 text-start font-medium">
                  {e.debit.name}
                </th>
                <td className="p-3 text-end font-semibold">{amount}</td>
                <td className="p-3 text-end text-muted-foreground">—</td>
              </tr>
              <tr>
                <th scope="row" className="p-3 text-start font-medium">
                  {e.credit.name}
                </th>
                <td className="p-3 text-end text-muted-foreground">—</td>
                <td className="p-3 text-end font-semibold">{amount}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <KeyValueList
          items={[
            { label: "رقم القيد", value: <bdi>{e.number}</bdi> },
            { label: "التاريخ", value: formatDateAr(e.date) },
            { label: "الطريقة", value: paymentMethodLabels[e.method] },
            { label: "سجّله", value: e.createdByName },
            ...(e.reference
              ? [{ label: "رقم الإيصال", value: <bdi>{e.reference}</bdi> }]
              : []),
          ]}
        />
        {e.paymentId && paymentsOn && seesPayments && (
          <Button variant="outline" onClick={() => setReceipt(true)}>
            <ReceiptIcon aria-hidden />
            عرض الإيصال
          </Button>
        )}
        {related.length > 0 && (
          <section aria-label="قيود مرتبطة" className="grid gap-2">
            <h3 className="font-semibold">قيود مرتبطة</h3>
            <ul className="grid divide-y rounded-xl border">
              {related.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    onClick={() => onShow(x)}
                    className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 p-3 text-start hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span className="grid">
                      <span className="font-medium">
                        {journalEntryTypeLabels[x.type]}
                      </span>
                      <span className="text-small text-muted-foreground">
                        {formatDateAr(x.date)}
                      </span>
                    </span>
                    <MoneyText value={money(x.amountMinor, x.currency)} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </SheetPanel>
  );
}
