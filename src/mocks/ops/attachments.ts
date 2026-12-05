import {
  ATTACHMENT_MAX_BYTES,
  UploadAttachmentInput,
  type Attachment,
  type Id,
} from "@/shared/schemas";
import { notFound, validation } from "@/shared/errors";
import type { MockDb, OpContext } from "../types";

/** Bytes of a base64 data URL (what would be stored). */
export const dataUrlBytes = (dataUrl: string): number => {
  const comma = dataUrl.indexOf(",");
  const body = comma >= 0 ? dataUrl.slice(comma + 1) : "";
  const padding = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
};

export function uploadAttachment(
  ctx: OpContext,
  raw: UploadAttachmentInput,
): Attachment {
  const parsed = UploadAttachmentInput.safeParse(raw);
  if (!parsed.success)
    throw validation("الملف غير صالح (JPG أو PNG فقط)", parsed.error.issues);
  const { dataUrl, mimeType } = parsed.data;
  if (!dataUrl.startsWith(`data:${mimeType};base64,`))
    throw validation("نوع الملف لا يطابق محتواه");
  const sizeBytes = dataUrlBytes(dataUrl);
  if (sizeBytes <= 0) throw validation("الملف فارغ");
  if (sizeBytes > ATTACHMENT_MAX_BYTES)
    throw validation("حجم الملف أكبر من المسموح");
  const row: Attachment = {
    ...parsed.data,
    id: ctx.newId(),
    sizeBytes,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  ctx.db.attachments.push(row);
  return row;
}

export function requireAttachment(db: MockDb, id: Id): Attachment {
  const row = db.attachments.find((a) => a.id === id);
  if (!row) throw notFound("الملف");
  return row;
}
