import { z } from "zod";
import { auditFields, Id } from "./common";

/** What a user may upload. */
export const UploadMime = z.enum(["image/jpeg", "image/png"]);
/** What can be stored (demo seed data uses SVG placeholders). */
export const AttachmentMime = z.enum([...UploadMime.options, "image/svg+xml"]);
export type AttachmentMime = z.infer<typeof AttachmentMime>;

/**
 * A stored file. The mock keeps the bytes as a data URL in the row; the real
 * API will keep them in object storage and hand out short-lived URLs, so the
 * UI only ever asks for `url` and never builds one itself.
 */
export const Attachment = z.object({
  id: Id,
  fileName: z.string().min(1),
  mimeType: AttachmentMime,
  sizeBytes: z.int().positive(),
  dataUrl: z.string().startsWith("data:image/"),
  ...auditFields,
});
export type Attachment = z.infer<typeof Attachment>;

/** What a form sends: the file as a data URL (the service measures it). */
export const UploadAttachmentInput = z.object({
  fileName: z.string().min(1),
  mimeType: UploadMime,
  dataUrl: z.string().startsWith("data:image/"),
});
export type UploadAttachmentInput = z.infer<typeof UploadAttachmentInput>;

/** What a reader gets back for display. */
export const AttachmentContent = z.object({
  id: Id,
  mimeType: AttachmentMime,
  url: z.string(),
});
export type AttachmentContent = z.infer<typeof AttachmentContent>;

/** Largest file the service accepts (photos are compressed well below it). */
export const ATTACHMENT_MAX_BYTES = 1_000_000;
