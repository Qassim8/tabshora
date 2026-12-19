import { useCallback, useState } from "react";
import { useDocumentOutput } from "@/hooks/useDocumentOutput";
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

export type { PdfState } from "@/hooks/useDocumentOutput";

export const receiptFileName = (number: string | null) =>
  `إيصال-${number ?? "بلا-رقم"}.pdf`;

/**
 * A receipt screen's way out: the chosen paper (A4 or 80 mm) on top of the
 * shared document output (off-screen copy, background PDF, print, WhatsApp).
 */
export function useReceiptOutput(
  data: ReceiptDocData | null,
  defaultPaper: ReceiptPaper,
) {
  const [paper, setPaper] = useState<ReceiptPaper>(defaultPaper);
  const markTipSeen = useUiStore((s) => s.markThermalTipSeen);
  const out = useDocumentOutput({
    key: data ? `${data.number}|${data.status}|${data.refundedMinor}` : null,
    paper,
    fileName: receiptFileName(data?.number ?? null),
    noun: "الإيصال",
    render: () =>
      data && <ReceiptDocument data={data} paper={paper} fixedWidth />,
    makePdf: receiptPdf,
    printFn: printReceipt,
    shareFn: sendReceiptOnWhatsApp,
  });
  const { print: printDoc } = out;
  const print = useCallback(() => {
    if (paper === "thermal80") markTipSeen();
    printDoc();
  }, [paper, markTipSeen, printDoc]);

  return { ...out, paper, setPaper, print };
}
