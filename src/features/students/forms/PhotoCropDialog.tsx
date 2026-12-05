import { useCallback, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { cropToPhoto } from "@/lib/image";
import { PHOTO_ASPECT } from "@/shared/photo";

type PhotoCropDialogProps = {
  /** Object URL of the picked file. */
  source: string;
  onCancel: () => void;
  /** The cropped, compressed JPEG. */
  onDone: (photo: Blob) => void | Promise<void>;
};

/**
 * Crop to 4:5 and zoom. Loaded on demand (the cropper is only needed when a
 * photo is picked). Confirming compresses to the size limit.
 */
export default function PhotoCropDialog({
  source,
  onCancel,
  onDone,
}: PhotoCropDialogProps) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onComplete = useCallback((_: Area, pixels: Area) => setArea(pixels), []);

  const confirm = async () => {
    if (!area || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDone(await cropToPhoto(source, area));
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر معالجة الصورة");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>قصّ الصورة</DialogTitle>
          <DialogDescription>
            حرّك الصورة وكبّرها لتظهر الوجه كاملاً داخل الإطار.
          </DialogDescription>
        </DialogHeader>
        <div className="relative h-80 overflow-hidden rounded-lg bg-muted" dir="ltr">
          <Cropper
            image={source}
            crop={crop}
            zoom={zoom}
            aspect={PHOTO_ASPECT}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={onComplete}
          />
        </div>
        <label className="grid gap-1 text-small">
          التكبير
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-full"
          />
        </label>
        {error && <Notice tone="danger" title={error} />}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
            إلغاء
          </Button>
          <Button
            type="button"
            onClick={() => void confirm()}
            disabled={!area || busy}
          >
            {busy ? "جارٍ المعالجة…" : "اعتماد الصورة"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
