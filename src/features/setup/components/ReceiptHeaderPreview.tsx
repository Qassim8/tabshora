import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { receiptText as text } from "../lib/receiptText";
import { ReceiptHeader, type ReceiptHeaderData } from "./ReceiptHeader";

export type { ReceiptHeaderData } from "./ReceiptHeader";

/** A grey bar standing in for the receipt body. */
const Bar = ({ w }: { w: string }) => (
  <span aria-hidden className={cn("block h-1.5 rounded-full bg-muted", w)} />
);

/** A4: logo and name side by side, the details in small type underneath. */
function A4Paper({ data }: { data: ReceiptHeaderData }) {
  return (
    <div
      data-testid="receipt-a4"
      className="mx-auto grid w-full max-w-md content-start gap-5 rounded-sm border bg-white p-6 text-black shadow-md"
      style={{ aspectRatio: "210 / 297" }}
    >
      <ReceiptHeader data={data} paper="a4" />
      <div className="grid gap-2">
        <span className="text-xs font-semibold">إيصال</span>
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
  return (
    <div
      data-testid="receipt-thermal"
      className="mx-auto grid w-[19rem] max-w-full content-start justify-items-center gap-3 border bg-white px-4 py-5 text-center text-black shadow-md"
    >
      <ReceiptHeader data={data} paper="thermal80" />
      <div className="w-full border-t border-dashed border-black" />
      <span className="text-xs font-semibold">إيصال</span>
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
