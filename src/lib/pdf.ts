/**
 * The smallest PDF that holds one picture per page: the receipt is drawn by
 * the browser (so Arabic is shaped and joined by the browser itself), taken
 * as a JPEG, and wrapped here. JPEG goes in as-is (DCTDecode), so the file
 * is barely bigger than the picture and no PDF library is needed.
 */

export type PdfImagePage = {
  /** JPEG file bytes. */
  jpeg: Uint8Array;
  /** The picture's pixel size. */
  widthPx: number;
  heightPx: number;
  /** Page size in millimetres; the picture is fitted and centred on it. */
  pageWidthMm: number;
  pageHeightMm: number;
};

const PT_PER_MM = 72 / 25.4;
const ascii = (s: string) => new TextEncoder().encode(s);
const num = (n: number) => (Math.round(n * 100) / 100).toString();

/** PDF bytes with one page per picture. */
export function imagesToPdf(
  pages: readonly PdfImagePage[],
  title = "Receipt",
): Uint8Array {
  if (pages.length === 0) throw new Error("لا صفحات في الملف");
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (c: Uint8Array) => {
    chunks.push(c);
    length += c.length;
  };
  const obj = (n: number, body: Uint8Array[]) => {
    offsets[n] = length;
    push(ascii(`${n} 0 obj\n`));
    body.forEach(push);
    push(ascii("\nendobj\n"));
  };

  // Header; the second line marks the file as binary for old tools.
  push(ascii("%PDF-1.4\n%"));
  push(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // 1 catalog, 2 pages, 3 info, then per page: page, image, contents.
  const firstPage = 4;
  const kids = pages.map((_, i) => `${firstPage + i * 3} 0 R`).join(" ");
  obj(1, [ascii("<< /Type /Catalog /Pages 2 0 R >>")]);
  obj(2, [ascii(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`)]);
  const safeTitle = title.replace(/[^\x20-\x7e]/g, "").replace(/[()\\]/g, "");
  obj(3, [ascii(`<< /Title (${safeTitle}) /Producer (Tabshora) >>`)]);

  pages.forEach((p, i) => {
    const pageNo = firstPage + i * 3;
    const W = p.pageWidthMm * PT_PER_MM;
    const H = p.pageHeightMm * PT_PER_MM;
    const scale = Math.min(W / p.widthPx, H / p.heightPx);
    const w = p.widthPx * scale;
    const h = p.heightPx * scale;
    const x = (W - w) / 2;
    const y = H - h; // top of the page
    obj(pageNo, [
      ascii(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] ` +
          `/Resources << /XObject << /Im0 ${pageNo + 1} 0 R >> /ProcSet [/PDF /ImageC] >> ` +
          `/Contents ${pageNo + 2} 0 R >>`,
      ),
    ]);
    obj(pageNo + 1, [
      ascii(
        `<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      ),
      p.jpeg,
      ascii("\nendstream"),
    ]);
    const content = ascii(
      `q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)} cm /Im0 Do Q`,
    );
    obj(pageNo + 2, [
      ascii(`<< /Length ${content.length} >>\nstream\n`),
      content,
      ascii("\nendstream"),
    ]);
  });

  const count = firstPage + pages.length * 3;
  const xrefAt = length;
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++)
    xref += `${String(offsets[n] ?? 0).padStart(10, "0")} 00000 n \n`;
  push(ascii(xref));
  push(
    ascii(
      `trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`,
    ),
  );

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
