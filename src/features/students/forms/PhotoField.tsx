import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useFormContext, useController } from "react-hook-form";
import { CameraIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useAttachment, useUploadAttachment } from "@/hooks/queries";
import { blobToDataUrl } from "@/lib/image";
import {
  PHOTO_ASPECT,
  PHOTO_SOURCE_TYPES,
  photoSourceProblem,
} from "@/shared/photo";
import type { Id } from "@/shared/schemas";

const PhotoCropDialog = lazy(() => import("./PhotoCropDialog"));

type PhotoFieldProps = {
  value: Id | null;
  onChange: (attachmentId: Id | null) => void;
  disabled?: boolean;
};

/**
 * Pick a JPG/PNG, crop it to 4:5, compress it and upload it; the form holds
 * only the attachment id. Not wired to react-hook-form on purpose so it can
 * sit in any form (registration, identity sheet).
 */
export function PhotoField({ value, onChange, disabled }: PhotoFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const photo = useAttachment(value);
  const upload = useUploadAttachment();
  const [source, setSource] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sizeKb, setSizeKb] = useState<number | null>(null);

  // Free the picked file's object URL when it is done with.
  useEffect(
    () => () => {
      if (source) URL.revokeObjectURL(source);
    },
    [source],
  );

  const pick = (file: File | undefined) => {
    if (!file) return;
    const issue = photoSourceProblem(file);
    setProblem(issue);
    if (issue) return;
    setSource(URL.createObjectURL(file));
  };

  const finish = async (blob: Blob) => {
    const { id } = await upload.mutateAsync({
      fileName: "student-photo.jpg",
      mimeType: "image/jpeg",
      dataUrl: await blobToDataUrl(blob),
    });
    setSizeKb(Math.round(blob.size / 1024));
    onChange(id);
    setSource(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div
        className="grid w-24 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground"
        style={{ aspectRatio: PHOTO_ASPECT }}
      >
        {photo.data ? (
          <img src={photo.data.url} alt="صورة الطالب" className="size-full object-cover" />
        ) : (
          <CameraIcon aria-hidden className="size-6" />
        )}
      </div>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            <CameraIcon />
            {value ? "تغيير الصورة" : "رفع صورة"}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => {
                onChange(null);
                setSizeKb(null);
              }}
            >
              <Trash2Icon />
              إزالة
            </Button>
          )}
        </div>
        <p className="text-caption text-muted-foreground">
          JPG أو PNG. تُقصّ بنسبة 4:5 وتُضغط تلقائياً
          {sizeKb !== null && ` (الحجم ${sizeKb} ك.ب)`}.
        </p>
        <input
          ref={input}
          type="file"
          accept={PHOTO_SOURCE_TYPES.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-label="اختيار ملف الصورة"
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = ""; // the same file can be picked again
          }}
        />
      </div>
      {problem && <Notice tone="danger" title={problem} className="w-full" />}
      {source && (
        <Suspense fallback={null}>
          <PhotoCropDialog
            source={source}
            onCancel={() => setSource(null)}
            onDone={finish}
          />
        </Suspense>
      )}
    </div>
  );
}

/** The photo inside a form whose values include `photoAttachmentId`. */
export function FormPhotoField({ disabled }: { disabled?: boolean }) {
  const { control } = useFormContext<{ photoAttachmentId: Id | null }>();
  const { field } = useController({ control, name: "photoAttachmentId" });
  return (
    <PhotoField
      value={field.value}
      onChange={field.onChange}
      disabled={disabled}
    />
  );
}
