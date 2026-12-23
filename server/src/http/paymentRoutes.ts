/**
 * The payment routes (docs/server/02-api.md §7.7). They need the fees
 * module; a route only reads the request and calls the service, which checks
 * the permission and the scope. Writes carry `Idempotency-Key` (§6).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { Id, IsoDate, PaymentMethod, PaymentStatus } from "@/shared/schemas";
import type { Db } from "../db";
import { requireModule } from "../services/access";
import { idempotencyKeyOf } from "../services/idempotency";
import { getPaymentDraft, getReceipt, listPayments } from "../services/payments/read";
import { approvePayment, createPayment } from "../services/payments/receive";
import { cancelPayment, refundPayment } from "../services/payments/undo";
import type { ReceiptKeys } from "../services/payments/token";
import type { Ctx } from "../services/setup/common";

const IdParam = z.object({ id: Id });
const ListQuery = z.object({
  branchId: Id.nullable().optional().transform((v) => v ?? null),
  search: z.string().optional(),
  status: PaymentStatus.optional(),
  familyAccountId: Id.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  method: PaymentMethod.optional(),
  receivedBy: Id.optional(),
  sortBy: z.enum(["receivedOn", "number"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
});
const DraftQuery = z.object({ academicYearId: Id, branchId: Id });

export type PaymentRouteDeps = { db: Db; clock: () => Date; keys: ReceiptKeys };

export function registerPaymentRoutes(app: FastifyInstance, { db, clock, keys }: PaymentRouteDeps): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    requireModule(app.modules, "fees");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };
  const keyOf = (req: FastifyRequest) => idempotencyKeyOf(req.headers["idempotency-key"]);

  api.get("/api/v1/payments", { config: { branchScoped: true }, schema: { querystring: ListQuery } }, async (req) =>
    listPayments(ctxOf(req), req.query),
  );
  api.get(
    "/api/v1/families/:id/payment-draft",
    { config: { branchScoped: true }, schema: { params: IdParam, querystring: DraftQuery } },
    async (req) => getPaymentDraft(ctxOf(req), req.params.id, req.query),
  );
  api.get("/api/v1/payments/:id/receipt", { schema: { params: IdParam } }, async (req) =>
    getReceipt(ctxOf(req), keys, req.params.id),
  );

  api.post("/api/v1/payments", async (req, reply) =>
    reply.code(201).send(await createPayment(ctxOf(req), keys, keyOf(req), req.body)),
  );
  api.post("/api/v1/payments/:id/approve", { schema: { params: IdParam } }, async (req) =>
    approvePayment(ctxOf(req), keys, keyOf(req), req.params.id),
  );
  api.post("/api/v1/payments/:id/cancel", { schema: { params: IdParam } }, async (req) =>
    cancelPayment(ctxOf(req), keys, keyOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/payments/:id/refunds", { schema: { params: IdParam } }, async (req, reply) =>
    reply.code(201).send(await refundPayment(ctxOf(req), keyOf(req), req.params.id, req.body)),
  );
}
