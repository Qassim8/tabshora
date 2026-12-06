import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ImageIcon, UploadIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useAttachment, useUploadAttachment } from "@/hooks/queries";
import { blobToDataUrl, cropToLogo } from "@/lib/image";
import {
  LOGO_ASPECT,
  PHOTO_SOURCE_TYPES,
  photoSourceProblem,
} from "@/shared/photo";
import type { Id } from "@/shared/schemas";

const CropDialog = lazy(
  () => import("@/features/students/forms/PhotoCropDialog"),
);

type Props = {
  value: Id | null;
  onChange: (id: Id | null) => void;
  disabled?: boolean;
};

/** Pick a JPG/PNG, crop it square, compress it and upload it. */
export function LogoField({ value, onChange, disabled }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const logo = useAttachment(value);
  const upload = useUploadAttachment();
  const [source, setSource] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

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
    if (!issue) setSource(URL.createObjectURL(file));
  };

  const finish = async (blob: Blob) => {
    const { id } = await upload.mutateAsync({
      fileName: "school-logo.jpg",
      mimeType: "image/jpeg",
      dataUrl: await blobToDataUrl(blob),
    });
    onChange(id);
    setSource(null);
  };

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="grid size-24 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground">
        {logo.data ? (
          <img
            src={logo.data.url}
            alt="شعار المدرسة"
            className="size-full object-cover"
          />
        ) : (
          <ImageIcon aria-hidden className="size-7" />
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
            <UploadIcon />
            {value ? "تغيير الشعار" : "رفع الشعار"}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onChange(null)}
            >
              <Trash2Icon />
              إزالة
            </Button>
          )}
        </div>
        <p className="text-caption text-muted-foreground">
          JPG أو PNG. يُقصّ مربعاً ويُضغط تلقائياً.
        </p>
        <input
          ref={input}
          type="file"
          accept={PHOTO_SOURCE_TYPES.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-label="اختيار ملف الشعار"
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {problem && <Notice tone="danger" title={problem} className="w-full" />}
      {source && (
        <Suspense fallback={null}>
          <CropDialog
            source={source}
            aspect={LOGO_ASPECT}
            encode={cropToLogo}
            title="قصّ الشعار"
            description="حرّك الشعار وكبّره ليظهر كاملاً داخل المربع."
            confirmLabel="اعتماد الشعار"
            onCancel={() => setSource(null)}
            onDone={finish}
          />
        </Suspense>
      )}
    </div>
  );
}
