/**
 * Attachments (02-api §7.6). Upload and `get` need a session; `get` hands out
 * a signed link that lives five minutes, and `/files/:id` serves the bytes to
 * whoever holds a valid one (an `<img>` sends nothing else).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError, forbidden } from "@/shared/errors";
import { Id } from "@/shared/schemas";
import type { Db } from "../db";
import { checkFileUrl } from "../files/signedUrl";
import type { FileStore } from "../files/store";
import { getAttachment, storedFile, uploadAttachment } from "../services/attachments";
import type { Ctx } from "../services/setup/common";

/** A 1 MB file as a base64 data URL, plus the JSON around it. */
const UPLOAD_BODY_LIMIT = 1.5 * 1024 * 1024;

const IdParam = z.object({ id: Id });
const Link = z.object({ exp: z.coerce.number().int().positive(), sig: z.string().min(1).max(100) });

export type AttachmentRouteDeps = { db: Db; clock: () => Date; files: FileStore; secret: string };

export function registerAttachmentRoutes(app: FastifyInstance, deps: AttachmentRouteDeps): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    return { db: deps.db, actor: req.actor, modules: app.modules, now: deps.clock(), requestId: String(req.id) };
  };

  api.post("/api/v1/attachments", { bodyLimit: UPLOAD_BODY_LIMIT }, async (req, reply) =>
    reply.code(201).send(await uploadAttachment(ctxOf(req), deps.files, req.body)),
  );
  api.get("/api/v1/attachments/:id", { schema: { params: IdParam } }, async (req) =>
    getAttachment(ctxOf(req), deps.secret, req.params.id),
  );
  api.get(
    "/api/v1/files/:id",
    { config: { public: true }, schema: { params: IdParam, querystring: Link } },
    async (req, reply) => {
      const left = checkFileUrl(deps.secret, req.params.id, req.query.exp, req.query.sig, deps.clock());
      if (left === null) throw forbidden("انتهت صلاحية الرابط؛ حدّث الصفحة");
      const file = await storedFile(deps.db, deps.files, req.params.id);
      return reply
        .header("content-type", file.mimeType)
        .header("x-content-type-options", "nosniff")
        // A file opened on its own runs nothing (the demo placeholders are SVG).
        .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
        .header("cache-control", `private, max-age=${left}`)
        .send(file.bytes);
    },
  );
}
