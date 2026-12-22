/**
 * The payment routes (docs/server/02-api.md §7.7). They need the fees
 * module; a route only reads the request and calls the service, which checks
 * the permission and the scope. Writes carry `Idempotency-Key` (§6).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { Id } from "@/shared/schemas";
import type { Db } from "../db";
import { requireModule } from "../services/access";
import { idempotencyKeyOf } from "../services/idempotency";
import { approvePayment, createPayment } from "../services/payments/receive";
import type { ReceiptKeys } from "../services/payments/token";
import type { Ctx } from "../services/setup/common";

const IdParam = z.object({ id: Id });

export type PaymentRouteDeps = { db: Db; clock: () => Date; keys: ReceiptKeys };

export function registerPaymentRoutes(app: FastifyInstance, { db, clock, keys }: PaymentRouteDeps): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    requireModule(app.modules, "fees");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };
  const keyOf = (req: FastifyRequest) => idempotencyKeyOf(req.headers["idempotency-key"]);

  api.post("/api/v1/payments", async (req, reply) =>
    reply.code(201).send(await createPayment(ctxOf(req), keys, keyOf(req), req.body)),
  );
  api.post("/api/v1/payments/:id/approve", { schema: { params: IdParam } }, async (req) =>
    approvePayment(ctxOf(req), keys, keyOf(req), req.params.id),
  );
}
