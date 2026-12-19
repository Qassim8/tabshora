/**
 * Getting a printed document out of the screen (receipts, the cash day
 * statement): print (one @page per paper), a PDF to share, and WhatsApp.
 * The PDF is a picture of what the browser drew (html-to-image, loaded on
 * first use) inside `imagesToPdf`, so Arabic is joined and in the right
 * direction exactly as on screen, with the logo and the QR.
 */
import { imagesToPdf } from "@/lib/pdf";
import { whatsappUrl } from "@/shared/phone";

/** A4 page, or an 80 mm thermal roll as long as the document. */
export type DocumentPaper = "a4" | "thermal80";

const MM_PER_PX = 25.4 / 96;

/** Safari and every iOS browser (WebKit) may draw a blank first frame. */
export const isWebKit = () =>
  typeof navigator !== "undefined" &&
  /AppleWebKit/i.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg|Android/i.test(navigator.userAgent);

/** Embedded once per page load: the font files are read a single time. */
let fontCss: Promise<string> | null = null;

async function waitForAssets(node: HTMLElement) {
  await document.fonts.ready;
  await Promise.all(
    Array.from(node.querySelectorAll("img")).map((img) =>
      img.complete ? Promise.resolve() : img.decode().catch(() => undefined),
    ),
  );
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("تعذّر تجهيز الملف"))),
      "image/jpeg",
      quality,
    ),
  );

/** Sharp enough to read and scan, small enough for WhatsApp. */
const PIXEL_RATIO: Record<DocumentPaper, number> = { a4: 2, thermal80: 2 };
export const JPEG_QUALITY = 0.85;

/**
 * The document as a PDF file: A4 page, or an 80 mm page as long as the
 * document. `node` is the document drawn at its exact paper width.
 */
export async function documentPdf(
  node: HTMLElement,
  paper: DocumentPaper,
  fileName: string,
): Promise<File> {
  const { toCanvas, getFontEmbedCSS } = await import("html-to-image");
  await waitForAssets(node);
  fontCss ??= getFontEmbedCSS(node).catch((e: unknown) => {
    fontCss = null;
    throw e;
  });
  const options = {
    pixelRatio: PIXEL_RATIO[paper],
    backgroundColor: "#ffffff",
    fontEmbedCSS: await fontCss,
  };
  let canvas = await toCanvas(node, options);
  // The installed html-to-image has no stabilizationAttempts: draw again.
  if (isWebKit()) canvas = await toCanvas(node, options);
  const jpeg = new Uint8Array(
    await (await toJpeg(canvas, JPEG_QUALITY)).arrayBuffer(),
  );
  const widthMm = paper === "a4" ? 210 : 80;
  const heightMm =
    paper === "a4" ? 297 : (widthMm * canvas.height) / canvas.width;
  const pdf = imagesToPdf(
    [
      {
        jpeg,
        widthPx: canvas.width,
        heightPx: canvas.height,
        pageWidthMm: widthMm,
        pageHeightMm: heightMm,
      },
    ],
    fileName.replace(/\.pdf$/i, ""),
  );
  return new File([pdf.buffer as ArrayBuffer], fileName, {
    type: "application/pdf",
  });
}

/**
 * Opens the print dialog for the document in `root` (its first child is the
 * document at paper width). Everything else on the page is hidden while
 * printing; the @page rule is the paper's: A4, or 80 mm wide and exactly
 * as long as this document, with no margins.
 */
export function printDocument(root: HTMLElement, paper: DocumentPaper) {
  const receipt = root.firstElementChild;
  const style = document.createElement("style");
  if (paper === "a4") {
    style.textContent = "@page { size: A4 portrait; margin: 0; }";
  } else {
    const h =
      receipt instanceof HTMLElement
        ? Math.ceil(receipt.offsetHeight * MM_PER_PX) + 4
        : 200;
    style.textContent = `@page { size: 80mm ${h}mm; margin: 0; }`;
  }
  document.head.appendChild(style);
  root.classList.add("is-printing");
  document.body.classList.add("printing-receipt");
  let cleaned = false;
  const done = () => {
    if (cleaned) return;
    cleaned = true;
    style.remove();
    root.classList.remove("is-printing");
    document.body.classList.remove("printing-receipt");
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
  // Browsers whose print() does not block: afterprint cleans up instead.
  window.setTimeout(done, 60_000);
}

export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The phone's share sheet can take the PDF (WhatsApp is picked there). */
export const canShareFile = (file: File | null): file is File =>
  file !== null &&
  typeof navigator !== "undefined" &&
  typeof navigator.canShare === "function" &&
  navigator.canShare({ files: [file] });

export type WhatsAppOutcome = "shared" | "downloaded" | "opened";

/**
 * Phone with file sharing: the share sheet with the PDF and the text, at
 * once (it must run inside the tap, so the file is ready beforehand).
 * Otherwise: the PDF is downloaded and wa.me opens with the text ready.
 */
export function shareOnWhatsApp(p: {
  file: File | null;
  text: string;
  phone: string;
  preferShare: boolean;
}): { outcome: WhatsAppOutcome; url: string | null; share?: Promise<void> } {
  if (p.preferShare && canShareFile(p.file)) {
    const share = navigator.share({ files: [p.file], text: p.text });
    return { outcome: "shared", url: null, share };
  }
  if (p.file) downloadFile(p.file);
  // No number (a report for the management): WhatsApp asks for the chat.
  const url = p.phone
    ? whatsappUrl(p.phone, p.text)
    : `https://wa.me/?text=${encodeURIComponent(p.text)}`;
  if (url) window.open(url, "_blank", "noopener,noreferrer");
  return { outcome: p.file ? "downloaded" : "opened", url };
}
