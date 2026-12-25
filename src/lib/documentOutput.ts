/**
 * Getting a printed document out of the screen (receipts, the cash day
 * statement): print (one @page per paper), a PDF to share, and WhatsApp.
 * The PDF is a picture of what the browser drew (html-to-image, loaded on
 * first use) inside `imagesToPdf`, so Arabic is joined and in the right
 * direction exactly as on screen, with the logo and the QR.
 */
import { imagesToPdf, type PdfImagePage } from "@/lib/pdf";
import { whatsappUrl } from "@/shared/phone";

/** A4 page (upright or on its side), or an 80 mm thermal roll as long as the document. */
export type DocumentPaper = "a4" | "a4-landscape" | "thermal80";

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
const PIXEL_RATIO: Record<DocumentPaper, number> = {
  a4: 2,
  "a4-landscape": 2,
  thermal80: 2,
};
/** The page in millimetres; the roll is as long as its document. */
const PAGE_MM: Record<DocumentPaper, { width: number; height: number | null }> =
  {
    a4: { width: 210, height: 297 },
    "a4-landscape": { width: 297, height: 210 },
    thermal80: { width: 80, height: null },
  };
export const JPEG_QUALITY = 0.85;

/**
 * Where a tall picture is cut into pages: each cut as near the end of the
 * page as it can be without going through a row (`safeBottoms` are the
 * bottoms of whole rows and blocks), or exactly at the end when none fits.
 * Returns the cut positions, ending with `totalPx`. Pure, so it is tested.
 */
export function pageCuts(
  totalPx: number,
  pagePx: number,
  safeBottoms: readonly number[],
): number[] {
  const cuts: number[] = [];
  let start = 0;
  while (totalPx - start > pagePx + 1) {
    const limit = start + pagePx;
    // Never a sliver of a page: the cut is in the last 60% of the page.
    const fitting = safeBottoms.filter(
      (b) => b > start + pagePx * 0.4 && b <= limit,
    );
    const cut = fitting.length > 0 ? Math.max(...fitting) : limit;
    cuts.push(cut);
    start = cut;
  }
  cuts.push(totalPx);
  return cuts;
}

/** The picture between two heights, as its own JPEG. */
async function sliceJpeg(
  canvas: HTMLCanvasElement,
  from: number,
  to: number,
  quality: number,
): Promise<{ jpeg: Uint8Array; widthPx: number; heightPx: number }> {
  const part = document.createElement("canvas");
  part.width = canvas.width;
  part.height = Math.max(1, Math.round(to - from));
  const ctx = part.getContext("2d");
  if (!ctx) throw new Error("تعذّر تجهيز الملف");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, part.width, part.height);
  ctx.drawImage(canvas, 0, Math.round(from), canvas.width, part.height, 0, 0, canvas.width, part.height);
  return {
    jpeg: new Uint8Array(await (await toJpeg(part, quality)).arrayBuffer()),
    widthPx: part.width,
    heightPx: part.height,
  };
}

/**
 * The document as a PDF file: A4 page(s), or an 80 mm page as long as the
 * document. `node` is the document drawn at its exact paper width. An A4
 * document taller than a page (a long report) is cut into pages between rows.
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
  const { width: widthMm, height } = PAGE_MM[paper];
  const heightMm = height ?? (widthMm * canvas.height) / canvas.width;
  const pageDef = { pageWidthMm: widthMm, pageHeightMm: heightMm };
  const pagePx = (canvas.width * heightMm) / widthMm;
  let pages: PdfImagePage[];
  if (height !== null && canvas.height > pagePx + 1) {
    const scale = canvas.height / Math.max(1, node.offsetHeight);
    const top = node.getBoundingClientRect().top;
    const bottoms = Array.from(
      node.querySelectorAll("tr, section, header, footer, p"),
    ).map((el) => (el.getBoundingClientRect().bottom - top) * scale);
    const cuts = pageCuts(canvas.height, pagePx, bottoms);
    pages = [];
    let from = 0;
    for (const to of cuts) {
      pages.push({ ...(await sliceJpeg(canvas, from, to, JPEG_QUALITY)), ...pageDef });
      from = to;
    }
  } else {
    const jpeg = new Uint8Array(
      await (await toJpeg(canvas, JPEG_QUALITY)).arrayBuffer(),
    );
    pages = [
      { jpeg, widthPx: canvas.width, heightPx: canvas.height, ...pageDef },
    ];
  }
  const pdf = imagesToPdf(pages, fileName.replace(/\.pdf$/i, ""));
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
  if (paper !== "thermal80") {
    // A document that runs over several pages (a long report) asks for
    // page margins; receipts and statements fill their one page themselves.
    const margin =
      (receipt instanceof HTMLElement && receipt.dataset.printMargin) || "0";
    style.textContent = `@page { size: A4 ${paper === "a4" ? "portrait" : "landscape"}; margin: ${margin}; }`;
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

/** The WhatsApp chat (wa.me carries text only, never a file). */
export function whatsappChatUrl(phone: string, text: string): string {
  // No number (a report for the management): WhatsApp asks for the chat.
  return (
    (phone && whatsappUrl(phone, text)) ||
    `https://wa.me/?text=${encodeURIComponent(text)}`
  );
}

/**
 * The PDF to another app: the share sheet where the browser shares files
 * (it must run inside the tap, so the file is ready beforehand), else the
 * file is downloaded to be attached by hand.
 */
export function sharePdfFile(p: {
  file: File;
  /** Empty = the file alone. */
  text: string;
}): { outcome: "shared" | "downloaded"; share?: Promise<void> } {
  if (canShareFile(p.file)) {
    const share = navigator.share({
      files: [p.file],
      ...(p.text ? { text: p.text } : {}),
    });
    return { outcome: "shared", share };
  }
  downloadFile(p.file);
  return { outcome: "downloaded" };
}

/**
 * Browser with file sharing (phones, and desktops that have a share sheet):
 * the share sheet with the PDF and the text, at once (it must run inside
 * the tap, so the file is ready beforehand). Otherwise: the PDF is
 * downloaded and wa.me opens with the text ready (a link cannot attach).
 */
export function shareOnWhatsApp(p: {
  file: File | null;
  text: string;
  phone: string;
  /** Tests turn it off; the browser's own support decides otherwise. */
  preferShare?: boolean;
}): { outcome: WhatsAppOutcome; url: string | null; share?: Promise<void> } {
  if (p.preferShare !== false && canShareFile(p.file)) {
    const share = navigator.share({ files: [p.file], text: p.text });
    return { outcome: "shared", url: null, share };
  }
  if (p.file) downloadFile(p.file);
  const url = whatsappChatUrl(p.phone, p.text);
  window.open(url, "_blank", "noopener,noreferrer");
  return { outcome: p.file ? "downloaded" : "opened", url };
}
