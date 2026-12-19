/**
 * The receipt's way out of the screen: the shared document output (print,
 * PDF inside src/lib/pdf.ts, WhatsApp) under the names the receipt uses.
 * Kept as its own module so tests can stand in for the PDF step.
 */
export {
  canShareFile,
  documentPdf as receiptPdf,
  downloadFile,
  isWebKit,
  JPEG_QUALITY,
  printDocument as printReceipt,
  shareOnWhatsApp as sendReceiptOnWhatsApp,
  type WhatsAppOutcome,
} from "@/lib/documentOutput";
