import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useUiStore } from "@/stores/ui";
import type { ReceiptPaper } from "@/features/setup/components/ReceiptHeader";
import {
  ReceiptDocument,
  type ReceiptDocData,
} from "../components/ReceiptDocument";
import {
  printReceipt,
  receiptPdf,
  sendReceiptOnWhatsApp,
} from "../lib/receiptOutput";

export type PdfState =
  | { status: "working"; file: null }
  | { status: "ready"; file: File }
  | { status: "failed"; file: null };

export const receiptFileName = (number: string | null) =>
  `إيصال-${number ?? "بلا-رقم"}.pdf`;

/**
 * Everything a receipt screen needs to get the receipt out: the chosen
 * paper, a copy drawn off screen at paper width (printed, and pictured for
 * the PDF), the PDF prepared in the background as soon as the screen
 * shows (so «إرسال عبر واتساب» can share it inside the tap), and print.
 */
export function useReceiptOutput(
  data: ReceiptDocData | null,
  defaultPaper: ReceiptPaper,
) {
  const [paper, setPaperState] = useState<ReceiptPaper>(defaultPaper);
  const [result, setResult] = useState<{
    key: string;
    file: File | null;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const coarse = useMediaQuery("(pointer: coarse)");
  const markTipSeen = useUiStore((s) => s.markThermalTipSeen);
  const key = data
    ? `${data.number}|${data.status}|${data.refundedMinor}|${paper}`
    : null;

  const pdf: PdfState =
    result && result.key === key
      ? result.file
        ? { status: "ready", file: result.file }
        : { status: "failed", file: null }
      : { status: "working", file: null };

  useEffect(() => {
    if (!data || key === null) return;
    let alive = true;
    // After the off-screen copy has painted (and its logo loaded).
    const t = window.setTimeout(() => {
      const node = rootRef.current?.firstElementChild;
      if (!(node instanceof HTMLElement)) return;
      receiptPdf(node, paper, receiptFileName(data.number)).then(
        (file) => alive && setResult({ key, file }),
        () => alive && setResult({ key, file: null }),
      );
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // The key holds what changes the picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const print = useCallback(() => {
    if (!rootRef.current) return;
    if (paper === "thermal80") markTipSeen();
    printReceipt(rootRef.current, paper);
  }, [paper, markTipSeen]);

  /** Must be called straight from the click (share needs the user's tap). */
  const sendWhatsApp = useCallback(
    (text: string, phone: string) => {
      const res = sendReceiptOnWhatsApp({
        file: pdf.file,
        text,
        phone,
        preferShare: coarse,
      });
      if (res.outcome === "shared") {
        res.share?.catch((e: unknown) => {
          // Closing the share sheet is not an error.
          if (e instanceof DOMException && e.name === "AbortError") return;
          toast.error("تعذّرت المشاركة. جرّب مرة أخرى.");
        });
      } else if (res.outcome === "downloaded") {
        toast.success("نُزّل ملف الإيصال", {
          description: "أرفق الملف الذي نُزّل في محادثة واتساب التي فُتحت.",
        });
      } else {
        toast.info("فُتح واتساب بنص الإيصال", {
          description: "تعذّر تجهيز ملف PDF؛ يمكنك طباعة الإيصال بدلاً منه.",
        });
      }
      return res;
    },
    [pdf.file, coarse],
  );

  const copy =
    data &&
    createPortal(
      <div ref={rootRef} className="receipt-print-root" aria-hidden>
        <ReceiptDocument data={data} paper={paper} fixedWidth />
      </div>,
      document.body,
    );

  return {
    paper,
    setPaper: setPaperState,
    pdf,
    print,
    sendWhatsApp,
    /** Render once; it is portalled to <body>. */
    copy,
  };
}
