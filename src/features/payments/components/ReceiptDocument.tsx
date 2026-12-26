import { Fragment, type CSSProperties } from "react";
import { MoneyText } from "@/components/ui/money-text";
import { PayerNumber } from "@/components/ui/payer-number";
import { PhoneText } from "@/components/ui/phone-text";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { paymentMethodLabels } from "@/shared/labels";
import { bankakNotes } from "@/shared/messages";
import { money } from "@/shared/money";
import type {
  CurrencyCode,
  IsoDate,
  PaymentStatus,
  ReceiptSnapshot,
} from "@/shared/schemas";
import {
  ReceiptHeader,
  type ReceiptPaper,
} from "@/features/setup/components/ReceiptHeader";
import { PAPER_WIDTH_PX } from "../lib/paper";
import { QrCode } from "./QrCode";

export type ReceiptDocData = {
  number: string | null;
  receivedOn: IsoDate;
  currency: CurrencyCode;
  notes: string | null;
  status: PaymentStatus;
  cancelReason: string | null;
  receipt: ReceiptSnapshot;
  refundedMinor: number;
  /** Absolute link of the verification page (the QR). */
  verifyUrl: string | null;
};


const shortDate = (d: IsoDate) => {
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
};

function methodsText(r: ReceiptSnapshot, currency: CurrencyCode) {
  if (r.lines.length === 1) {
    const l = r.lines[0];
    return l ? paymentMethodLabels[l.method] : "";
  }
  return (
    <>
      مختلط:{" "}
      {r.lines.map((l, i) => (
        <Fragment key={i}>
          {i > 0 && " + "}
          {paymentMethodLabels[l.method]}{" "}
          <MoneyText value={money(l.amountMinor, currency)} />
        </Fragment>
      ))}
    </>
  );
}

/** «الثالث - أ» */
const placeOf = (c: ReceiptSnapshot["children"][number]) =>
  [c.gradeName, c.sectionName].filter(Boolean).join(" - ");

/**
 * The receipt as printed and shared, from the copy frozen at payment
 * (DEC-023). Two real layouts, not one scaled: an A4 sheet, and a narrow
 * 80 mm roll for thermal printers. Plain black on white so it prints and
 * photocopies well; a cancelled receipt says «ملغى» across the page.
 */
export function ReceiptDocument({
  data,
  paper,
  fixedWidth = false,
  className,
}: {
  data: ReceiptDocData;
  paper: ReceiptPaper;
  /** Exact paper width (print and PDF); otherwise fluid up to it. */
  fixedWidth?: boolean;
  className?: string;
}) {
  const r = data.receipt;
  const c = data.currency;
  const thermal = paper === "thermal80";
  const cancelled = data.status === "cancelled";
  const m = (amountMinor: number) => money(amountMinor, c);
  const width: CSSProperties = fixedWidth
    ? { width: PAPER_WIDTH_PX[paper] }
    : { maxWidth: PAPER_WIDTH_PX[paper] };
  const payments = [
    ...r.earlierPayments.map((p) => ({ ...p, current: false })),
    {
      number: data.number ?? "",
      receivedOn: data.receivedOn,
      amountMinor: r.amountMinor,
      current: true,
    },
  ];
  const header = {
    name: r.school.name,
    logoAttachmentId: r.school.logoAttachmentId,
    address: r.school.address,
    phone: r.school.phone,
    taxNumber: r.school.taxNumber,
    commercialRegister: r.school.commercialRegister,
    receiptFooter: r.school.footer,
  };
  const titleBlock = (
    <div className={cn("grid gap-0.5", thermal ? "text-center" : "text-end")}>
      <p className={cn("font-bold", thermal ? "text-base" : "text-xl")}>
        إيصال استلام
      </p>
      <p className="text-[12px]">
        رقم <bdi className="tabular font-semibold">{data.number}</bdi>
      </p>
      <p className="text-[12px]">{formatDateAr(data.receivedOn)}</p>
    </div>
  );
  const rule = thermal
    ? "border-t border-dashed border-black"
    : "border-t border-neutral-300";

  return (
    <article
      dir="rtl"
      lang="ar"
      data-testid={`receipt-${paper}`}
      data-paper={paper}
      aria-label={`إيصال رقم ${data.number ?? ""}`}
      style={width}
      className={cn(
        "relative isolate mx-auto grid w-full content-start overflow-hidden bg-white text-black",
        thermal
          ? "gap-3 px-[15px] py-4 text-[12px] leading-snug"
          : "gap-5 p-10 text-[13px] leading-relaxed",
        className,
      )}
    >
      {cancelled && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 grid place-items-center"
        >
          <span
            className={cn(
              "-rotate-[24deg] rounded-xl border-[6px] border-red-600/45 px-6 font-bold text-red-600/40",
              thermal ? "text-6xl" : "text-[140px]",
            )}
          >
            ملغى
          </span>
        </div>
      )}

      <ReceiptHeader
        data={header}
        paper={paper}
        aside={thermal ? undefined : titleBlock}
      />
      {thermal && (
        <>
          <div className={rule} />
          {titleBlock}
        </>
      )}

      {cancelled && (
        <p className="rounded-md border-2 border-red-600 px-3 py-2 text-center font-bold text-red-700">
          هذا الإيصال ملغى
          {data.cancelReason ? ` — ${data.cancelReason}` : ""}
        </p>
      )}
      {data.refundedMinor > 0 && (
        <p className="rounded-md border border-black px-3 py-2 text-center font-semibold">
          سُجّل استرداد من هذا الإيصال: <MoneyText value={m(data.refundedMinor)} />
        </p>
      )}

      <div className="grid gap-0.5">
        <p className={cn("font-semibold", thermal ? "text-[13px]" : "text-base")}>
          مرحباً أ. {r.payer.fullName}
        </p>
        <PayerNumber value={r.payer.payerNumber} className="text-[12px]" />
      </div>

      <section
        aria-label="المبلغ المستلم"
        className={cn(
          "grid gap-1 rounded-lg border-2 border-black",
          thermal ? "justify-items-center p-3 text-center" : "p-5",
        )}
      >
        <span className="text-[12px]">المبلغ المستلم</span>
        <MoneyText
          value={m(r.amountMinor)}
          className={cn("leading-tight font-bold", thermal ? "text-[26px]" : "text-[40px]")}
        />
        <span>
          طريقة الدفع: <span className="font-semibold">{methodsText(r, c)}</span>
        </span>
        {r.lines.some((l) => l.reference) && (
          <span className="text-[12px]">
            مرجع التحويل:{" "}
            <bdi dir="ltr">
              {r.lines
                .map((l) => l.reference)
                .filter(Boolean)
                .join("، ")}
            </bdi>
          </span>
        )}
        {bankakNotes(r.lines, c).map((note) => (
          <span key={note} className="text-[12px] font-semibold">
            {note}
          </span>
        ))}
        {data.notes && <span className="text-[12px]">ملاحظة: {data.notes}</span>}
      </section>

      <section aria-label="دفعاتك" className="grid gap-1.5">
        <h4 className="font-bold">
          دفعاتك{r.academicYearName ? ` في عام ${r.academicYearName}` : ""}
        </h4>
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="border-b border-black text-start">
              <th className="py-1 text-start font-semibold">التاريخ</th>
              {!thermal && <th className="py-1 text-start font-semibold">رقم الإيصال</th>}
              <th className="py-1 text-end font-semibold">المبلغ</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p, i) => (
              <tr
                key={`${p.number}-${i}`}
                className={cn(
                  "border-b border-neutral-300",
                  p.current && "bg-neutral-200 font-bold",
                )}
              >
                <td className="px-1 py-1">
                  <bdi className="tabular">{shortDate(p.receivedOn)}</bdi>
                  {p.current && <span className="ms-1">(هذه الدفعة)</span>}
                </td>
                {!thermal && (
                  <td className="px-1 py-1">
                    <bdi className="tabular">{p.number}</bdi>
                  </td>
                )}
                <td className="px-1 py-1 text-end">
                  <MoneyText value={m(p.amountMinor)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section
        aria-label="الملخص"
        className={cn(
          "grid gap-2 rounded-lg bg-neutral-100 p-3",
          !thermal && "grid-cols-3 p-4",
        )}
      >
        <Figure label="المطلوب للعام" value={<MoneyText value={m(r.totals.netMinor)} />} thermal={thermal} />
        <Figure label="المدفوع حتى الآن" value={<MoneyText value={m(r.totals.paidMinor)} />} thermal={thermal} />
        <Figure
          label="المتبقي"
          strong
          value={<MoneyText value={m(r.totals.remainingMinor)} />}
          thermal={thermal}
        />
        {r.totals.creditMinor > 0 && (
          <p className={cn("text-[12px] font-semibold", !thermal && "col-span-3")}>
            رصيد لولي الأمر: <MoneyText value={m(r.totals.creditMinor)} />
          </p>
        )}
        {r.nextDue && (
          <p className={cn("text-[12px]", !thermal && "col-span-3")}>
            الموعد القادم:{" "}
            <span className="font-semibold">{formatDateAr(r.nextDue.dueDate)}</span>{" "}
            بمبلغ <MoneyText value={m(r.nextDue.amountMinor)} className="font-semibold" />
          </p>
        )}
      </section>

      {r.children.length > 0 && (
        <section aria-label="الأبناء" className="grid gap-1">
          <h4 className="font-bold">الأبناء المشمولون</h4>
          <ul className={cn("grid gap-0.5", !thermal && "grid-cols-2")}>
            {r.children.map((ch) => (
              <li key={ch.studentId}>
                {ch.fullName}
                {placeOf(ch) && <span className="text-neutral-700"> ({placeOf(ch)})</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={rule} />
      <footer
        className={cn(
          "grid gap-3",
          thermal ? "justify-items-center text-center" : "grid-cols-[1fr_auto] items-end",
        )}
      >
        <div className="grid gap-3">
          <p>
            المستلم: <span className="font-semibold">{r.receivedByName}</span>
          </p>
          <p>
            التوقيع: <span className="inline-block w-40 border-b border-black align-bottom">&nbsp;</span>
          </p>
          <p className="text-[11px] text-neutral-700">
            {r.branch.name}
            {r.branch.phone && (
              <>
                {" — "}
                <PhoneText value={r.branch.phone} />
              </>
            )}
          </p>
        </div>
        {data.verifyUrl && (
          <div className="grid justify-items-center gap-1">
            <QrCode
              value={data.verifyUrl}
              label="رمز التحقق من الإيصال"
              className={thermal ? "size-28" : "size-28"}
            />
            <span className="max-w-32 text-center text-[10px] leading-tight">
              امسح الرمز للتأكد من صحة الإيصال
            </span>
          </div>
        )}
      </footer>
      {r.school.footer && (
        <p className="border-t border-neutral-300 pt-2 text-center text-[11px] text-neutral-700">
          {r.school.footer}
        </p>
      )}
    </article>
  );
}

function Figure({
  label,
  value,
  strong = false,
  thermal,
}: {
  label: string;
  value: React.ReactNode;
  strong?: boolean;
  thermal: boolean;
}) {
  return (
    <div
      className={cn(
        thermal ? "flex items-baseline justify-between gap-2" : "grid gap-0.5",
      )}
    >
      <span className={cn("text-[12px]", strong && "font-bold")}>{label}</span>
      <span
        className={cn(
          strong ? "font-bold" : "font-semibold",
          strong ? (thermal ? "text-lg" : "text-2xl") : thermal ? "" : "text-base",
        )}
      >
        {value}
      </span>
    </div>
  );
}
