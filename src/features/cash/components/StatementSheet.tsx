import { DownloadIcon, PrinterIcon, SendIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FittedPaper } from "@/components/ui/fitted-paper";
import { SheetPanel } from "@/components/ui/sheet";
import { useBranches, useSchoolSettings } from "@/hooks/queries";
import { useDocumentOutput } from "@/hooks/useDocumentOutput";
import { downloadFile } from "@/lib/documentOutput";
import { PAPER_WIDTH_PX } from "@/features/payments/lib/paper";
import { effectiveTimezone, formatDateAr } from "@/shared/dates";
import { closingMessage } from "@/shared/messages";
import { DEFAULT_TIMEZONE, type CashDayView } from "@/shared/schemas";
import { CashStatement, type StatementData } from "./CashStatement";

const statementFileName = (branchName: string, date: string) =>
  `بيان-الصندوق-${branchName.replace(/\s+/g, "-")}-${date}.pdf`;

/**
 * The closed day's statement: an A4 preview, «طباعة البيان», «حفظ PDF» and
 * «إرسال عبر واتساب», through the same output as the receipt (the PDF is
 * prepared in the background so sharing happens inside the tap).
 */
export function StatementSheet({
  view,
  onOpenChange,
}: {
  view: CashDayView;
  onOpenChange: (open: boolean) => void;
}) {
  const school = useSchoolSettings().data;
  const branch = useBranches().data?.find(
    (b) => b.id === view.cashbox.branchId,
  );
  const closing = view.closing;
  const data: StatementData | null =
    school && closing
      ? {
          header: {
            name: school.name,
            logoAttachmentId: school.logoAttachmentId,
            address: branch?.address ?? school.address,
            phone: branch?.phone ?? school.phone,
            taxNumber: school.taxNumber,
            commercialRegister: school.commercialRegister,
            receiptFooter: null,
          },
          branchName: view.cashbox.branchName,
          cashboxName: view.cashbox.name,
          timezone: effectiveTimezone(
            school ?? { timezone: DEFAULT_TIMEZONE },
            branch,
          ),
          closing,
        }
      : null;
  const fileName = statementFileName(view.cashbox.branchName, view.date);
  const out = useDocumentOutput({
    key: data ? `${closing?.id}` : null,
    paper: "a4",
    fileName,
    noun: "البيان",
    render: () => data && <CashStatement data={data} />,
  });
  const working = out.pdf.status === "working";

  return (
    <SheetPanel
      open
      onOpenChange={onOpenChange}
      title={`بيان إقفال يوم ${formatDateAr(view.date)}`}
      description="يُطبع على ورق A4، أو يُحفظ PDF ويُرسل للإدارة."
      footer={
        <div className="grid w-full gap-2 sm:grid-cols-3">
          <Button size="lg" onClick={out.print} disabled={!data}>
            <PrinterIcon aria-hidden />
            طباعة البيان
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
          <Button
            size="lg"
            variant="outline"
            disabled={working || !closing || !school}
            onClick={() =>
              closing &&
              school &&
              out.sendWhatsApp(
                closingMessage({
                  schoolName: school.name,
                  branchName: view.cashbox.branchName,
                  date: view.date,
                  currency: closing.currency,
                  expectedMinor: closing.expectedMinor,
                  countedMinor: closing.countedMinor,
                  differenceMinor: closing.differenceMinor,
                  handedOverMinor: closing.handedOverMinor,
                  carriedMinor: closing.carriedMinor,
                }),
                school.financePolicy.closingManagerPhone ?? "",
              )
            }
          >
            <SendIcon aria-hidden />
            {working ? "جاري التجهيز…" : "إرسال عبر واتساب"}
          </Button>
        </div>
      }
    >
      {data && (
        <FittedPaper paperWidth={PAPER_WIDTH_PX.a4}>
          <CashStatement data={data} />
        </FittedPaper>
      )}
      {out.copy}
    </SheetPanel>
  );
}
