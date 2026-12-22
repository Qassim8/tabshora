import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  documentPdf,
  downloadFile,
  printDocument,
  sharePdfFile,
  whatsappChatUrl,
  shareOnWhatsApp,
  type DocumentPaper,
} from "@/lib/documentOutput";

export type PdfState =
  | { status: "working"; file: null }
  | { status: "ready"; file: File }
  | { status: "failed"; file: null };

export type DocumentOutputOptions = {
  /** What changes the picture; null = nothing to output yet. */
  key: string | null;
  paper: DocumentPaper;
  fileName: string;
  /** The document at its paper width (drawn off screen, printed, pictured). */
  render: () => ReactNode;
  /** «الإيصال» / «البيان», in the messages. */
  noun: string;
  /** Stand-ins for tests; the shared ones by default. */
  makePdf?: typeof documentPdf;
  printFn?: typeof printDocument;
  shareFn?: typeof shareOnWhatsApp;
};

/**
 * Everything a screen needs to get a document out: a copy drawn off screen
 * at paper width (printed, and pictured for the PDF), the PDF prepared in
 * the background as soon as the screen shows (so a share can carry it
 * inside the tap), print, the PDF share and WhatsApp.
 */
export function useDocumentOutput({
  key,
  paper,
  fileName,
  render,
  noun,
  makePdf = documentPdf,
  printFn = printDocument,
  shareFn = shareOnWhatsApp,
}: DocumentOutputOptions) {
  const [result, setResult] = useState<{
    key: string;
    file: File | null;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fullKey = key === null ? null : `${key}|${paper}`;

  const pdf: PdfState =
    result && result.key === fullKey
      ? result.file
        ? { status: "ready", file: result.file }
        : { status: "failed", file: null }
      : { status: "working", file: null };

  useEffect(() => {
    if (fullKey === null) return;
    let alive = true;
    // After the off-screen copy has painted (and its logo loaded).
    const t = window.setTimeout(() => {
      const node = rootRef.current?.firstElementChild;
      if (!(node instanceof HTMLElement)) return;
      makePdf(node, paper, fileName).then(
        (file) => alive && setResult({ key: fullKey, file }),
        () => alive && setResult({ key: fullKey, file: null }),
      );
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // The key holds what changes the picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey]);

  const print = useCallback(() => {
    if (rootRef.current) printFn(rootRef.current, paper);
  }, [paper, printFn]);

  /** Must be called straight from the click (share needs the user's tap). */
  const sendWhatsApp = useCallback(
    (text: string, phone: string) => {
      const file = pdf.file;
      const res = shareFn({ file, text, phone });
      if (res.outcome === "shared") {
        res.share?.catch((e: unknown) => {
          // Closing the share sheet is not an error.
          if (e instanceof DOMException && e.name === "AbortError") return;
          // The share sheet refused (no longer a fresh tap, or no app took the
          // file): keep the file and offer the chat in one more tap.
          if (file) downloadFile(file);
          toast.error(`تعذّرت مشاركة ${noun}`, {
            description: file
              ? `نُزّل الملف. افتح المحادثة ثم أرفقه.`
              : undefined,
            action: {
              label: "فتح واتساب",
              onClick: () =>
                window.open(
                  whatsappChatUrl(phone, text),
                  "_blank",
                  "noopener,noreferrer",
                ),
            },
          });
        });
      } else if (res.outcome === "downloaded") {
        toast.success(`أُنزل ${noun}، أرفقه في المحادثة`, {
          description: res.url
            ? "فُتحت محادثة واتساب بالنص؛ اضغط على المشبك وأرفق الملف الذي نُزّل (في التنزيلات)."
            : "أرسل الملف الذي نُزّل في واتساب.",
          duration: 12_000,
        });
      } else {
        toast.info(`فُتح واتساب بنص ${noun}`, {
          description: `تعذّر تجهيز ملف PDF؛ يمكنك طباعة ${noun} بدلاً منه.`,
        });
      }
      return res;
    },
    [pdf.file, noun, shareFn],
  );

  /** «مشاركة PDF»: the file itself, no chat opened. Straight from the click. */
  const sharePdf = useCallback(
    (text: string) => {
      const file = pdf.file;
      if (!file) {
        toast.error("تعذّر تجهيز ملف PDF", {
          description: `اطبع ${noun} واختر «حفظ بصيغة PDF»، ثم أرسل الملف.`,
        });
        return;
      }
      const res = sharePdfFile({ file, text });
      if (res.outcome === "downloaded") {
        toast.success(`أُنزل ملف ${noun}`, {
          description:
            "هذا المتصفح لا يشارك الملفات مباشرة. تجد الملف في «التنزيلات»؛ أرفقه في المحادثة.",
          duration: 12_000,
        });
        return;
      }
      res.share?.catch((e: unknown) => {
        // Closing the share sheet is not an error.
        if (e instanceof DOMException && e.name === "AbortError") return;
        downloadFile(file);
        toast.error(`تعذّرت مشاركة ${noun}`, {
          description: "نُزّل الملف. أرفقه في المحادثة.",
        });
      });
    },
    [pdf.file, noun],
  );

  const copy =
    key !== null &&
    createPortal(
      <div ref={rootRef} className="receipt-print-root" aria-hidden>
        {render()}
      </div>,
      document.body,
    );

  return {
    pdf,
    print,
    sendWhatsApp,
    sharePdf,
    /** Render once; it is portalled to <body>. */
    copy,
  };
}
