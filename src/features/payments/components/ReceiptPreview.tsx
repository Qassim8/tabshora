import { useEffect, useRef, useState } from "react";
import { PrinterIcon, SendIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui";
import type { ReceiptPaper } from "@/features/setup/components/ReceiptHeader";
import type { PdfState } from "../hooks/useReceiptOutput";
import { PAPER_WIDTH_PX } from "../lib/paper";
import { ReceiptDocument, type ReceiptDocData } from "./ReceiptDocument";

const PAPERS: { key: ReceiptPaper; label: string }[] = [
  { key: "a4", label: "ورق A4" },
  { key: "thermal80", label: "حراري 80 مم" },
];

/**
 * The receipt at its real paper width, scaled down to fit its box: on a
 * phone the whole A4 page shows as it will print, not a cut-off part.
 */
function FittedReceipt({
  data,
  paper,
}: {
  data: ReceiptDocData;
  paper: ReceiptPaper;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  const paperWidth = PAPER_WIDTH_PX[paper];
  const zoom = width !== null && width < paperWidth ? width / paperWidth : 1;
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-muted/50 p-2 sm:p-4">
      <div ref={boxRef} className="w-full min-w-0">
        <div className="mx-auto w-fit shadow-md" style={{ zoom }}>
          <ReceiptDocument data={data} paper={paper} fixedWidth />
        </div>
      </div>
    </div>
  );
}

/** A4 or the thermal roll; the default comes from the school's settings. */
export function PaperToggle({
  value,
  onChange,
}: {
  value: ReceiptPaper;
  onChange: (p: ReceiptPaper) => void;
}) {
  return (
    <div role="radiogroup" aria-label="مقاس الإيصال" className="flex gap-2">
      {PAPERS.map((p) => {
        const on = value === p.key;
        return (
          <button
            key={p.key}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(p.key)}
            className={cn(
              "inline-flex h-11 items-center rounded-full border px-4 text-small font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:h-9",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card hover:bg-accent",
            )}
          >
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

/** Shown the first time the thermal paper is chosen. */
function ThermalTip() {
  const seen = useUiStore((s) => s.thermalTipSeen);
  const markSeen = useUiStore((s) => s.markThermalTipSeen);
  if (seen) return null;
  return (
    <Notice
      tone="info"
      actions={
        <Button size="sm" variant="outline" onClick={markSeen}>
          فهمت
        </Button>
      }
    >
      للطابعة الحرارية: اختر الورق 80mm وأوقف الرأس والتذييل في إعدادات
      الطباعة.
    </Notice>
  );
}

/** The receipt on screen, with the paper choice above it. */
export function ReceiptPreview({
  data,
  paper,
  onPaperChange,
}: {
  data: ReceiptDocData;
  paper: ReceiptPaper;
  onPaperChange: (p: ReceiptPaper) => void;
}) {
  return (
    <div className="grid min-w-0 gap-3">
      <PaperToggle value={paper} onChange={onPaperChange} />
      {paper === "thermal80" && <ThermalTip />}
      <FittedReceipt data={data} paper={paper} />
    </div>
  );
}

/** «طباعة» and «إرسال عبر واتساب», large; the WhatsApp one waits for the PDF. */
export function ReceiptButtons({
  pdf,
  onPrint,
  onWhatsApp,
  canWhatsApp,
}: {
  pdf: PdfState;
  onPrint: () => void;
  onWhatsApp: () => void;
  canWhatsApp: boolean;
}) {
  const working = pdf.status === "working";
  return (
    <>
      <Button size="lg" variant="outline" onClick={onPrint} className="max-sm:flex-1">
        <PrinterIcon />
        طباعة
      </Button>
      {canWhatsApp && (
        <Button
          size="lg"
          variant="outline"
          onClick={onWhatsApp}
          disabled={working}
          aria-busy={working || undefined}
          className="max-sm:flex-1"
        >
          <SendIcon />
          {working ? "جاري التجهيز…" : "إرسال عبر واتساب"}
        </Button>
      )}
    </>
  );
}
