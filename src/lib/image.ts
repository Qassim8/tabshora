import {
  encodeWithinLimit,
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
 * Crops the picture to `area`, draws it at 4:5 and encodes a JPEG no larger
 * than `maxBytes` (quality first, then size). A PNG with transparency gets a
 * white background, since JPEG has none.
 */
export async function cropToPhoto(
  sourceUrl: string,
  area: PixelCrop,
  maxBytes: number = PHOTO_MAX_BYTES,
): Promise<Blob> {
  const img = await loadImage(sourceUrl);
  return encodeWithinLimit((scale, quality) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(PHOTO_WIDTH * scale);
    canvas.height = Math.round(PHOTO_HEIGHT * scale);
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

export const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("تعذّر قراءة الملف"));
    reader.readAsDataURL(blob);
  });
