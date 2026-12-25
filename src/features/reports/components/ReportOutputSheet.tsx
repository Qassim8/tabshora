import { useState } from "react";
import { toast } from "sonner";
import { DownloadIcon, FileSpreadsheetIcon, PrinterIcon, SendIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FittedPaper } from "@/components/ui/fitted-paper";
import { SheetPanel } from "@/components/ui/sheet";
import { useDocumentOutput } from "@/hooks/useDocumentOutput";
import { downloadFile } from "@/lib/documentOutput";
import { A4_LANDSCAPE_PX, PAPER_WIDTH_PX } from "@/features/payments/lib/paper";
import { formatDateAr } from "@/shared/dates";
import type { ReportContext } from "@/shared/schemas";
import { exportReport } from "../lib/reportExcel";
import type { ReportTable } from "../lib/reportTables";
import { ReportDocument } from "./ReportDocument";
import { useReportHeader } from "./useReportHeader";

/**
 * «تصدير وطباعة» of one report: an A4 preview with Excel, print, PDF and
 * WhatsApp, through the same output as the receipt and the closing
 * statement (the PDF is prepared in the background so sharing happens
 * inside the tap).
 */
export function ReportOutputSheet({
  title,
  fileBase,
  context,
  tables,
  whatsappText,
  landscape = false,
  onOpenChange,
}: {
  title: string;
  /** File name stem: «تقرير-المحصل» (the dates and branch are added). */
  fileBase: string;
  context: ReportContext;
  tables: readonly ReportTable[];
  whatsappText: string;
  /** The page on its side, for a table of many columns. */
  landscape?: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const header = useReportHeader();
  const [exporting, setExporting] = useState(false);
  const fileName = `${fileBase}-${context.branchLabel.replace(/\s+/g, "-")}-${context.from}_${context.to}.pdf`;
  const doc = header && (
    <ReportDocument header={header} title={title} context={context} tables={tables} landscape={landscape} />
  );
  const out = useDocumentOutput({
    key: header
      ? `${fileBase}|${context.branchLabel}|${context.from}|${context.to}|${tables
          .map((t) => t.rows.length)
          .join(",")}`
      : null,
    paper: landscape ? "a4-landscape" : "a4",
    fileName,
    noun: "التقرير",
    render: () => doc,
  });
  const working = out.pdf.status === "working";

  const toExcel = async () => {
    setExporting(true);
    try {
      await exportReport(fileBase, title, tables, context);
      toast.success("تم التصدير إلى Excel");
    } catch {
      toast.error("تعذّر التصدير. أعد المحاولة.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <SheetPanel
      open
      onOpenChange={onOpenChange}
      size="lg"
      title={title}
      description={`${context.branchLabel} · من ${formatDateAr(context.from)} إلى ${formatDateAr(context.to)}`}
      footer={
        <div className="grid w-full gap-2 sm:grid-cols-4">
          <Button size="lg" onClick={out.print} disabled={!header}>
            <PrinterIcon aria-hidden />
            طباعة
          </Button>
          <Button
            size="lg"
            variant="outline"
            disabled={out.pdf.status !== "ready"}
            aria-busy={working || undefined}
            onClick={() => out.pdf.file && downloadFile(out.pdf.file)}
          >
            <DownloadIcon aria-hidden />
            حفظ PDF
          </Button>
          <Button size="lg" variant="outline" loading={exporting} onClick={() => void toExcel()}>
            <FileSpreadsheetIcon aria-hidden />
            Excel
          </Button>
          <Button
            size="lg"
            variant="outline"
            disabled={working || !header}
            onClick={() => out.sendWhatsApp(whatsappText, "")}
          >
            <SendIcon aria-hidden />
            {working ? "جاري التجهيز…" : "واتساب"}
          </Button>
        </div>
      }
    >
      {doc && <FittedPaper paperWidth={landscape ? A4_LANDSCAPE_PX : PAPER_WIDTH_PX.a4}>{doc}</FittedPaper>}
      {out.copy}
    </SheetPanel>
  );
}
