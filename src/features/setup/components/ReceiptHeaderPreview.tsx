import { useAttachment } from "@/hooks/queries";
import { PhoneText } from "@/components/ui/phone-text";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { Id } from "@/shared/schemas";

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

const text = (v: string | null) => (v && v.trim() !== "" ? v.trim() : null);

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

/** The lines under the name, in the order they print. */
function useLines(d: ReceiptHeaderData) {
  return {
    address: text(d.address),
    phone: text(d.phone),
    tax: text(d.taxNumber),
    register: text(d.commercialRegister),
  };
}

/** A grey bar standing in for the receipt body (the real one comes with fees). */
const Bar = ({ w }: { w: string }) => (
  <span aria-hidden className={cn("block h-1.5 rounded-full bg-muted", w)} />
);

/** A4: logo and name side by side, the details in small type underneath. */
function A4Paper({ data }: { data: ReceiptHeaderData }) {
  const l = useLines(data);
  return (
    <div
      data-testid="receipt-a4"
      className="mx-auto grid w-full max-w-md content-start gap-5 rounded-sm border bg-white p-6 text-black shadow-md"
      style={{ aspectRatio: "210 / 297" }}
    >
      <header className="grid gap-3 border-b-2 border-black pb-3">
        <div className="flex items-center gap-3">
          <Logo id={data.logoAttachmentId} className="size-14" />
          <h3 className="min-w-0 text-lg leading-tight font-bold">
            {text(data.name) ?? "اسم المدرسة"}
          </h3>
        </div>
        <dl className="grid gap-0.5 text-[11px] leading-snug text-neutral-700">
          {l.address && <div>{l.address}</div>}
          {l.phone && (
            <div className="flex gap-1">
              <dt>الهاتف:</dt>
              <dd>
                <PhoneText value={l.phone} />
              </dd>
            </div>
          )}
          {l.tax && (
            <div className="flex gap-1">
              <dt>الرقم الضريبي:</dt>
              <dd className="tabular" dir="ltr">
                {l.tax}
              </dd>
            </div>
          )}
          {l.register && (
            <div className="flex gap-1">
              <dt>السجل التجاري:</dt>
              <dd className="tabular" dir="ltr">
                {l.register}
              </dd>
            </div>
          )}
        </dl>
      </header>
      <div className="grid gap-2">
        <span className="text-xs font-semibold">سند قبض</span>
        <Bar w="w-2/3" />
        <Bar w="w-1/2" />
        <Bar w="w-3/4" />
        <Bar w="w-2/5" />
      </div>
      {text(data.receiptFooter) && (
        <p className="self-end border-t pt-2 text-center text-[11px] text-neutral-700">
          {text(data.receiptFooter)}
        </p>
      )}
    </div>
  );
}

/** Thermal 80 mm: one narrow centred column, dashed rules. */
function ThermalPaper({ data }: { data: ReceiptHeaderData }) {
  const l = useLines(data);
  return (
    <div
      data-testid="receipt-thermal"
      className="mx-auto grid w-[19rem] max-w-full content-start justify-items-center gap-3 border bg-white px-4 py-5 text-center text-black shadow-md"
    >
      <Logo id={data.logoAttachmentId} className="size-16" />
      <h3 className="text-base leading-tight font-bold">
        {text(data.name) ?? "اسم المدرسة"}
      </h3>
      <div className="grid gap-0.5 text-[11px] leading-snug">
        {l.address && <p>{l.address}</p>}
        {l.phone && (
          <p>
            <PhoneText value={l.phone} />
          </p>
        )}
        {l.tax && (
          <p>
            الرقم الضريبي: <span dir="ltr">{l.tax}</span>
          </p>
        )}
        {l.register && (
          <p>
            السجل التجاري: <span dir="ltr">{l.register}</span>
          </p>
        )}
      </div>
      <div className="w-full border-t border-dashed border-black" />
      <span className="text-xs font-semibold">سند قبض</span>
      <div className="grid w-full justify-items-center gap-2">
        <Bar w="w-3/4" />
        <Bar w="w-1/2" />
        <Bar w="w-2/3" />
      </div>
      {text(data.receiptFooter) && (
        <>
          <div className="w-full border-t border-dashed border-black" />
          <p className="text-[11px]">{text(data.receiptFooter)}</p>
        </>
      )}
    </div>
  );
}

/**
 * How the receipt header will print, from the school's own data, for the two
 * paper sizes the school may end up with (A4 sheet or 80 mm thermal roll).
 */
export function ReceiptHeaderPreview({ data }: { data: ReceiptHeaderData }) {
  return (
    <Tabs defaultValue="a4" className="grid gap-4">
      <TabsList aria-label="مقاس الورق">
        <TabsTrigger value="a4">ورق A4</TabsTrigger>
        <TabsTrigger value="thermal">إيصال حراري 80 مم</TabsTrigger>
      </TabsList>
      <TabsContent value="a4">
        <A4Paper data={data} />
      </TabsContent>
      <TabsContent value="thermal">
        <ThermalPaper data={data} />
      </TabsContent>
    </Tabs>
  );
}
