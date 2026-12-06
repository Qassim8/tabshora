/**
 * Student photos: JPG/PNG cropped to 4:5 and compressed to about 300 KB.
 * The browser-only part (canvas) lives in lib/image.ts; the search for a
 * size that fits is here so it can be tested without a canvas.
 */

/** Width : height of the crop (portrait, like a passport photo). */
export const PHOTO_ASPECT = 4 / 5;
/** Output size at scale 1 (4:5). */
export const PHOTO_WIDTH = 600;
export const PHOTO_HEIGHT = 750;
/** The compressed photo must not exceed this. */
export const PHOTO_MAX_BYTES = 300_000;
/** The school logo: a square, compressed to about 150 KB. */
export const LOGO_ASPECT = 1;
export const LOGO_SIZE = 400;
export const LOGO_MAX_BYTES = 150_000;
/** The picked file may be this large before cropping (phone cameras). */
export const PHOTO_MAX_SOURCE_BYTES = 15_000_000;
export const PHOTO_SOURCE_TYPES = ["image/jpeg", "image/png"] as const;

/** Tried in order: keep full size and lower the quality first, then shrink. */
const SCALES = [1, 0.85, 0.7, 0.55, 0.4] as const;
const QUALITIES = [0.9, 0.82, 0.74, 0.66, 0.58, 0.5] as const;

export class PhotoTooLargeError extends Error {
  constructor() {
    super("تعذّر تصغير الصورة إلى الحجم المسموح. جرّب صورة أخرى.");
  }
}

/**
 * Calls `encode(scale, quality)` from best to worst until the result is
 * within `maxBytes`. Throws PhotoTooLargeError if even the smallest is not.
 */
export async function encodeWithinLimit<T extends { size: number }>(
  encode: (scale: number, quality: number) => Promise<T>,
  maxBytes: number = PHOTO_MAX_BYTES,
): Promise<T> {
  for (const scale of SCALES) {
    for (const quality of QUALITIES) {
      const out = await encode(scale, quality);
      if (out.size <= maxBytes) return out;
    }
  }
  throw new PhotoTooLargeError();
}

/** Is this file one we accept as a photo source? Returns a message if not. */
export function photoSourceProblem(file: {
  type: string;
  size: number;
}): string | null {
  if (!(PHOTO_SOURCE_TYPES as readonly string[]).includes(file.type))
    return "اختر صورة بصيغة JPG أو PNG";
  if (file.size > PHOTO_MAX_SOURCE_BYTES)
    return "حجم الصورة كبير جداً (الحد 15 ميغابايت)";
  return null;
}
