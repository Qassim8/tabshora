/**
 * Attachments (02-api §7.6): a student's photo, the school logo and the
 * picture of a bank transfer on a receipt. The type
 * is read from the bytes, never from the name or what the client claims, and
 * the size is limited. Who may see a file follows what it is attached to.
 */
import crypto from "node:crypto";
import { sql } from "kysely";
import { forbidden, notFound, validation } from "@/shared/errors";
import { allows, can } from "@/shared/permissions";
import {
  ATTACHMENT_MAX_BYTES,
  UploadAttachmentInput,
  type AttachmentContent,
  type AttachmentMime,
  type Id,
} from "@/shared/schemas";
import type { Db, Tx } from "../db";
import { signedFileUrl } from "../files/signedUrl";
import type { FileStore } from "../files/store";
import { listAccess } from "./access";
import type { Ctx } from "./setup/common";
import { studentVisible } from "./students/common";

export const EXTENSION: Record<AttachmentMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/svg+xml": "svg",
};

export const storageKeyOf = (id: Id, mime: AttachmentMime) => `${id.slice(0, 2)}/${id}.${EXTENSION[mime]}`;

const startsWith = (bytes: Buffer, magic: number[]) => magic.every((b, i) => bytes[i] === b);

/** What the bytes really are, among the types a user may upload. */
export function sniffImage(bytes: Buffer): "image/jpeg" | "image/png" | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  return null;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function canUpload(ctx: Ctx): boolean {
  const { grants } = ctx.actor;
  return (
    can(grants, "create", "students") ||
    can(grants, "update", "students") ||
    can(grants, "update", "student_identity") ||
    can(grants, "update", "school_settings") ||
    // A bank transfer notice on a receipt (B3).
    can(grants, "create", "payments")
  );
}

export async function uploadAttachment(ctx: Ctx, files: FileStore, raw: unknown): Promise<{ id: Id }> {
  if (!canUpload(ctx)) throw forbidden();
  const parsed = UploadAttachmentInput.safeParse(raw);
  if (!parsed.success) throw validation("الملف غير صالح (JPG أو PNG فقط)", parsed.error.issues);
  const { dataUrl, mimeType, fileName } = parsed.data;
  const prefix = `data:${mimeType};base64,`;
  const body = dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : null;
  if (body === null || !BASE64.test(body)) throw validation("نوع الملف لا يطابق محتواه");
  const bytes = Buffer.from(body, "base64");
  if (bytes.length === 0) throw validation("الملف فارغ");
  if (bytes.length > ATTACHMENT_MAX_BYTES) throw validation("حجم الملف أكبر من المسموح");
  if (sniffImage(bytes) !== mimeType) throw validation("نوع الملف لا يطابق محتواه");

  const id = crypto.randomUUID();
  const storageKey = storageKeyOf(id, mimeType);
  await files.write(storageKey, bytes);
  try {
    await ctx.db
      .insertInto("attachments")
      .values({
        id,
        fileName,
        mimeType,
        sizeBytes: bytes.length,
        sha256: crypto.createHash("sha256").update(bytes).digest(),
        storageKey,
        createdBy: ctx.actor.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .execute();
  } catch (e) {
    await files.remove(storageKey).catch(() => undefined);
    throw e;
  }
  return { id };
}

/**
 * A photo a student may carry: a file this user uploaded, or the one the
 * student already has. Without this, anyone who can edit a student could
 * attach somebody else's file to them and read it.
 */
export async function requireOwnPhoto(q: Db | Tx, ctx: Ctx, attachmentId: Id, studentId: Id | null): Promise<void> {
  const row = await q.selectFrom("attachments").select("createdBy").where("id", "=", attachmentId).executeTakeFirst();
  if (!row) throw notFound("الملف");
  if (row.createdBy === ctx.actor.userId) return;
  const current = studentId
    ? await q.selectFrom("students").select("photoAttachmentId").where("id", "=", studentId).executeTakeFirst()
    : undefined;
  if (current?.photoAttachmentId !== attachmentId) throw notFound("الملف");
}

export async function getAttachment(ctx: Ctx, secret: string, id: Id): Promise<AttachmentContent> {
  const db = ctx.db;
  const row = await db
    .selectFrom("attachments")
    .select(["id", "mimeType", "createdBy"])
    .where("id", "=", id)
    .executeTakeFirst();
  if (!row) throw notFound("الملف");
  const content = () => ({
    id: row.id,
    mimeType: row.mimeType as AttachmentMime,
    url: signedFileUrl(secret, row.id, ctx.now),
  });

  // The school logo is on every receipt: any signed-in user may read it.
  const school = await db.selectFrom("schoolSettings").select("logoAttachmentId").executeTakeFirst();
  if (school?.logoAttachmentId === id) return content();

  // A transfer's picture: whoever may see its receipt, and who attached it.
  const notices = await db.selectFrom("paymentLines").innerJoin("payments", "payments.id", "paymentLines.paymentId")
    .select("payments.branchId").where("paymentLines.attachmentId", "=", id).execute();
  if (notices.length > 0) {
    const seen = listAccess(ctx.actor, "view", "payments");
    if (row.createdBy === ctx.actor.userId || notices.some((n) => allows(seen, { branchId: n.branchId })))
      return content();
    throw notFound("الملف");
  }

  const owner = await db.selectFrom("students").select("id").where("photoAttachmentId", "=", id).limit(1).executeTakeFirst();
  if (!owner) {
    // Not attached (or no longer): its uploader, or anyone when it is an earlier logo that a receipt was printed with.
    if (row.createdBy === ctx.actor.userId) return content();
    const printed = await db.selectFrom("payments").select("id")
      .where(sql<string>`receipt -> 'school' ->> 'logoAttachmentId'`, "=", id).limit(1).executeTakeFirst();
    if (!printed) throw notFound("الملف");
    return content();
  }
  const f = listAccess(ctx.actor, "view", "students");
  const seen = await sql<{ ok: boolean }>`
    select exists(select 1 from students s where s.photo_attachment_id = ${id} and ${studentVisible(f, "s.id")}) as ok`.execute(db);
  if (!seen.rows[0]?.ok) throw notFound("الملف");
  return content();
}

/** The stored file behind a valid link (the signature was checked by the route). */
export async function storedFile(db: Db, files: FileStore, id: Id) {
  const row = await db
    .selectFrom("attachments")
    .select(["mimeType", "storageKey"])
    .where("id", "=", id)
    .executeTakeFirst();
  if (!row) throw notFound("الملف");
  return { mimeType: row.mimeType, bytes: await files.read(row.storageKey) };
}
