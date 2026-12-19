import type { ReactNode } from "react";
import { MoneyText } from "@/components/ui/money-text";
import {
  ReceiptHeader,
  type ReceiptHeaderData,
} from "@/features/setup/components/ReceiptHeader";
import { PAPER_WIDTH_PX } from "@/features/payments/lib/paper";
import { formatDateAr, localDateTime } from "@/shared/dates";
import { paymentMethodLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import type { CashDayClosingItem } from "@/shared/schemas";

export type StatementData = {
  header: ReceiptHeaderData;
  branchName: string;
  cashboxName: string;
  /** The branch's zone, for the closing time. */
  timezone: string;
  closing: CashDayClosingItem;
};

/**
 * «بيان إقفال الصندوق» on one A4 page, printed from the closing's frozen
 * summary: opening, receipts, refunds, expenses by category, expected,
 * counted, difference, handed over, carried, the non-cash lines and the
 * signatures. Black on white, so it prints and pictures the same.
 */
export function CashStatement({ data }: { data: StatementData }) {
  const c = data.closing;
  const s = c.summary;
  const m = (v: number) => money(v, c.currency);
  const diffLabel =
    c.differenceMinor === 0
      ? "الفرق"
      : c.differenceMinor < 0
        ? "العجز"
        : "الزيادة";
  const titleBlock = (
    <div className="grid gap-0.5 text-end">
      <p className="text-xl font-bold">بيان إقفال الصندوق</p>
      <p className="text-[12px]">{formatDateAr(c.date)}</p>
      <p className="text-[12px]">
        {data.branchName} — {data.cashboxName}
      </p>
    </div>
  );
  return (
    <article
      dir="rtl"
      lang="ar"
      aria-label={`بيان إقفال يوم ${formatDateAr(c.date)}`}
      data-testid="cash-statement"
      style={{ width: PAPER_WIDTH_PX.a4, minHeight: 1123 }}
      className="mx-auto grid content-start gap-5 bg-white p-10 text-[13px] leading-relaxed text-black"
    >
      <ReceiptHeader data={data.header} paper="a4" aside={titleBlock} />

      <table className="w-full border-collapse">
        <tbody>
          <Row label="الرصيد الافتتاحي" value={m(s.openingMinor)} />
          <Row
            label={`المقبوض نقداً (عدد الإيصالات: ${s.receipts.count})`}
            value={m(s.receipts.amountMinor)}
          />
          {s.cancelledReceipts.amountMinor > 0 && (
            <Row
              label={`إيصالات أُلغيت اليوم (عددها: ${s.cancelledReceipts.count})`}
              value={m(s.cancelledReceipts.amountMinor)}
            />
          )}
          <Row
            label={`الاستردادات (عددها: ${s.refunds.count})`}
            value={m(s.refunds.amountMinor)}
          />
          <Row label="المصروفات النقدية" value={m(s.expenses.amountMinor)} />
          {s.expenses.byCategory.map((e) => (
            <Row
              key={e.categoryId}
              label={e.name}
              value={m(e.amountMinor)}
              indent
            />
          ))}
          {s.otherMinor !== 0 && <Row label="أخرى" value={m(s.otherMinor)} />}
          <Row label="المتوقع في الصندوق" value={m(c.expectedMinor)} strong />
          <Row label="المعدود" value={m(c.countedMinor)} strong />
          <Row label={diffLabel} value={m(Math.abs(c.differenceMinor))} />
          <Row label="المُسلَّم للإدارة" value={m(c.handedOverMinor)} />
          <Row
            label="الرصيد المرحَّل لليوم التالي"
            value={m(c.carriedMinor)}
            strong
          />
        </tbody>
      </table>

      {c.notes && (
        <p className="rounded-md border border-neutral-400 px-3 py-2">
          ملاحظة: {c.notes}
        </p>
      )}

      <section className="grid gap-2">
        <h3 className="font-bold">غير نقدي (للبيان فقط، لا يدخل الصندوق)</h3>
        {s.nonCash.length === 0 ? (
          <p className="text-neutral-600">لا شيء.</p>
        ) : (
          <table className="w-full border-collapse">
            <tbody>
              {s.nonCash.map((n) => (
                <Row
                  key={n.method}
                  label={`${paymentMethodLabels[n.method]} (العدد: ${n.count})`}
                  value={m(n.inMinor - n.outMinor)}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>

      <footer className="mt-6 grid grid-cols-2 gap-10 pt-4">
        <Signature label="أقفله" name={c.closedByName} />
        <Signature label="استلمه من الإدارة" name={null} />
        <p className="col-span-2 text-[11px] text-neutral-600">
          أُقفل في{" "}
          <bdi className="tabular">
            {localDateTime(data.timezone, new Date(c.closedAt))}
          </bdi>
        </p>
      </footer>
    </article>
  );
}

function Row({
  label,
  value,
  strong,
  indent,
}: {
  label: ReactNode;
  value: { amountMinor: number; currency: string };
  strong?: boolean;
  indent?: boolean;
}) {
  return (
    <tr
      className={
        strong ? "border-y-2 border-black" : "border-b border-neutral-300"
      }
    >
      <th
        scope="row"
        className={`py-2 text-start ${strong ? "font-bold" : "font-normal"} ${indent ? "ps-6 text-neutral-700" : ""}`}
      >
        {label}
      </th>
      <td className={`py-2 text-end ${strong ? "text-[15px] font-bold" : ""}`}>
        <MoneyText value={value} />
      </td>
    </tr>
  );
}

function Signature({ label, name }: { label: string; name: string | null }) {
  return (
    <div className="grid gap-6">
      <p>
        {label}: <span className="font-semibold">{name ?? ""}</span>
      </p>
      <p className="border-t border-black pt-1 text-[11px]">التوقيع</p>
    </div>
  );
}
