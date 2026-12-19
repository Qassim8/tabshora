import { useAttachment } from "@/hooks/queries";
import { PhoneText } from "@/components/ui/phone-text";
import { cn } from "@/lib/utils";
import type { Id } from "@/shared/schemas";
import { receiptText } from "../lib/receiptText";

export type ReceiptHeaderData = {
  name: string;
  logoAttachmentId: Id | null;
  address: string | null;
  /** E.164 when valid, or what is typed so far. */
  phone: string | null;
  taxNumber: string | null;
  commercialRegister: string | null;
  receiptFooter: string | null;
};

export type ReceiptPaper = "a4" | "thermal80";


function Logo({ id, className }: { id: Id | null; className?: string }) {
  const logo = useAttachment(id);
  if (!logo.data) return null;
  return (
    <img
      src={logo.data.url}
      alt=""
      className={cn("shrink-0 rounded-sm object-cover", className)}
    />
  );
}

/**
 * The school's receipt header (DEC-023): logo, name and the details in
 * print order. A4: side by side over a rule; 80 mm: one centred column.
 * `aside` sits opposite the name on A4 (the receipt title and number).
 */
export function ReceiptHeader({
  data,
  paper,
  aside,
}: {
  data: ReceiptHeaderData;
  paper: ReceiptPaper;
  aside?: React.ReactNode;
}) {
  const address = receiptText(data.address);
  const phone = receiptText(data.phone);
  const tax = receiptText(data.taxNumber);
  const register = receiptText(data.commercialRegister);
  const name = receiptText(data.name) ?? "اسم المدرسة";

  if (paper === "thermal80")
    return (
      <header className="grid justify-items-center gap-2 text-center">
        <Logo id={data.logoAttachmentId} className="size-16" />
        <h3 className="text-base leading-tight font-bold">{name}</h3>
        <div className="grid gap-0.5 text-[11px] leading-snug">
          {address && <p>{address}</p>}
          {phone && (
            <p>
              <PhoneText value={phone} />
            </p>
          )}
          {tax && (
            <p>
              الرقم الضريبي: <span dir="ltr">{tax}</span>
            </p>
          )}
          {register && (
            <p>
              السجل التجاري: <span dir="ltr">{register}</span>
            </p>
          )}
        </div>
      </header>
    );

  return (
    <header className="grid gap-3 border-b-2 border-black pb-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Logo id={data.logoAttachmentId} className="size-14" />
          <h3 className="min-w-0 text-lg leading-tight font-bold">{name}</h3>
        </div>
        {aside}
      </div>
      <dl className="grid gap-0.5 text-[11px] leading-snug text-neutral-700">
        {address && <div>{address}</div>}
        {phone && (
          <div className="flex gap-1">
            <dt>الهاتف:</dt>
            <dd>
              <PhoneText value={phone} />
            </dd>
          </div>
        )}
        {tax && (
          <div className="flex gap-1">
            <dt>الرقم الضريبي:</dt>
            <dd className="tabular" dir="ltr">
              {tax}
            </dd>
          </div>
        )}
        {register && (
          <div className="flex gap-1">
            <dt>السجل التجاري:</dt>
            <dd className="tabular" dir="ltr">
              {register}
            </dd>
          </div>
        )}
      </dl>
    </header>
  );
}
