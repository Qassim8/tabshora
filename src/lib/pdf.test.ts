import { describe, expect, it } from "vitest";
import { imagesToPdf } from "./pdf";

const latin1 = (b: Uint8Array) =>
  Array.from(b, (x) => String.fromCharCode(x)).join("");

/** A fake JPEG body: the writer copies bytes, it does not decode them. */
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

describe("imagesToPdf", () => {
  it("writes a valid single-page PDF around the JPEG, with exact xref offsets", () => {
    const pdf = imagesToPdf(
      [
        {
          jpeg,
          widthPx: 604,
          heightPx: 1500,
          pageWidthMm: 80,
          pageHeightMm: (80 * 1500) / 604,
        },
      ],
      "RCPT-RYD-000001",
    );
    const text = latin1(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/Filter /DCTDecode");
    expect(text).toContain(`/Length ${jpeg.length}`);
    expect(text).toContain(latin1(jpeg));

    const xrefAt = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe("xref");
    const entries = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n/g)].map(
      (m) => Number(m[1]),
    );
    expect(entries).toHaveLength(6);
    entries.forEach((offset, i) =>
      expect(text.slice(offset, offset + 8)).toBe(`${i + 1} 0 obj\n`),
    );
  });

  it("fits a tall picture on an A4 page, centred and at the top", () => {
    const text = latin1(
      imagesToPdf([
        { jpeg, widthPx: 1000, heightPx: 2000, pageWidthMm: 210, pageHeightMm: 297 },
      ]),
    );
    expect(text).toContain("/MediaBox [0 0 595.28 841.89]");
    const m = /q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/.exec(text);
    const [w, h, x, y] = (m?.slice(1) ?? []).map(Number);
    expect(h).toBeCloseTo(841.89, 1);
    expect(w).toBeCloseTo(420.94, 1);
    expect(x).toBeCloseTo((595.28 - 420.94) / 2, 1);
    expect(y).toBeCloseTo(0, 1);
  });
});
