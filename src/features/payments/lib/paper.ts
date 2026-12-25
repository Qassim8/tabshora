import type { ReceiptPaper } from "@/features/setup/components/ReceiptHeader";

/** Exact paper widths in CSS pixels (96 dpi): A4 = 210 mm, roll = 80 mm. */
export const PAPER_WIDTH_PX: Record<ReceiptPaper, number> = {
  a4: 794,
  thermal80: 302,
};

/** A4 on its side: 297 mm. */
export const A4_LANDSCAPE_PX = 1123;
