import {
  encodeWithinLimit,
  LOGO_MAX_BYTES,
  LOGO_SIZE,
  PHOTO_HEIGHT,
  PHOTO_MAX_BYTES,
  PHOTO_WIDTH,
} from "@/shared/photo";

/** A rectangle in the source picture's own pixels (from the cropper). */
export type PixelCrop = { x: number; y: number; width: number; height: number };

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("تعذّر قراءة الصورة"));
    img.src = src;
  });

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("تعذّر ضغط الصورة"))),
      "image/jpeg",
      quality,
    );
  });

/**
 * Crops the picture to `area`, draws it at `width` x `height` (scaled down
 * while the file is too big) and encodes a JPEG no larger than `maxBytes`
 * (quality first, then size). A PNG with transparency gets a white
 * background, since JPEG has none.
 */
async function cropAndEncode(
  sourceUrl: string,
  area: PixelCrop,
  width: number,
  height: number,
  maxBytes: number,
): Promise<Blob> {
  const img = await loadImage(sourceUrl);
  return encodeWithinLimit((scale, quality) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return Promise.reject(new Error("المتصفح لا يدعم معالجة الصور"));
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      img,
      area.x,
      area.y,
      area.width,
      area.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return toBlob(canvas, quality);
  }, maxBytes);
}

/** A student photo: 4:5. */
export const cropToPhoto = (
  sourceUrl: string,
  area: PixelCrop,
  maxBytes: number = PHOTO_MAX_BYTES,
) => cropAndEncode(sourceUrl, area, PHOTO_WIDTH, PHOTO_HEIGHT, maxBytes);

/** The school logo: a square. */
export const cropToLogo = (sourceUrl: string, area: PixelCrop) =>
  cropAndEncode(sourceUrl, area, LOGO_SIZE, LOGO_SIZE, LOGO_MAX_BYTES);

export const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("تعذّر قراءة الملف"));
    reader.readAsDataURL(blob);
  });

/**
 * A photo of a paper (a bank transfer notice): at most `maxSide` pixels on
 * the long side and `maxBytes`, as JPEG. Quality goes down first, then size.
 */
export async function shrinkToJpeg(
  sourceUrl: string,
  maxSide = 1600,
  maxBytes = 700_000,
): Promise<Blob> {
  const img = await loadImage(sourceUrl);
  const fit = Math.min(1, maxSide / Math.max(img.width, img.height));
  return cropAndEncode(
    sourceUrl,
    { x: 0, y: 0, width: img.width, height: img.height },
    Math.round(img.width * fit),
    Math.round(img.height * fit),
    maxBytes,
  );
}
