/**
 * The fees routes the family registration needs (docs/server/02-api.md
 * §7.7): the read-only preview of the fees step. The rest of finance
 * arrives with B2-4 and B3.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { AppError } from "@/shared/errors";
import type { Db } from "../db";
import { PreviewFamilyFeesInput, previewFamilyFees } from "../services/fees/preview";
import type { Ctx } from "../services/setup/common";

export function registerFeesRoutes(app: FastifyInstance, db: Db, clock: () => Date): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };

  // A read, sent as POST because the children travel in the body.
  api.post("/api/v1/registration-fees/family-preview", { schema: { body: PreviewFamilyFeesInput } }, async (req) =>
    previewFamilyFees(ctxOf(req), req.body),
  );
}
