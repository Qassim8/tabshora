/**
 * The canteen's routes (docs/server/02-api.md §7.9, DEC-049). They need the
 * canteen module; every write carries `Idempotency-Key`.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { CanteenReportStep, Id, IsoDate } from "@/shared/schemas";
import type { Db } from "../db";
import { requireModule } from "../services/access";
import {
  cancelPurchase,
  cancelRevenue,
  canteenReport,
  canteenSummary,
  canteenWeek,
  createPurchase,
  createRevenue,
  updatePurchase,
  updateRevenue,
} from "../services/canteen";
import { idempotencyKeyOf } from "../services/idempotency";
import type { Ctx } from "../services/setup/common";

const IdParam = z.object({ id: Id });
const BranchQuery = z.object({ branchId: Id.nullable().optional().transform((v) => v ?? null) });
const branchScoped = { branchScoped: true };

export function registerCanteenRoutes(app: FastifyInstance, { db, clock }: { db: Db; clock: () => Date }): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    requireModule(app.modules, "canteen");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };
  const keyOf = (req: FastifyRequest) => idempotencyKeyOf(req.headers["idempotency-key"]);

  api.get(
    "/api/v1/canteen/week",
    { config: branchScoped, schema: { querystring: BranchQuery.extend({ date: IsoDate.optional() }) } },
    async (req) => canteenWeek(ctxOf(req), req.query),
  );
  api.get(
    "/api/v1/canteen/summary",
    { config: branchScoped, schema: { querystring: BranchQuery.extend({ from: IsoDate, to: IsoDate }) } },
    async (req) => canteenSummary(ctxOf(req), req.query),
  );
  api.get(
    "/api/v1/canteen/report",
    { config: branchScoped, schema: { querystring: BranchQuery.extend({ from: IsoDate, to: IsoDate, step: CanteenReportStep }) } },
    async (req) => canteenReport(ctxOf(req), req.query),
  );
  api.post("/api/v1/canteen/revenues", async (req, reply) =>
    reply.code(201).send(await createRevenue(ctxOf(req), keyOf(req), req.body)),
  );
  api.put("/api/v1/canteen/revenues/:id", { schema: { params: IdParam } }, async (req) =>
    updateRevenue(ctxOf(req), keyOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/canteen/revenues/:id/cancel", { schema: { params: IdParam } }, async (req) =>
    cancelRevenue(ctxOf(req), keyOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/canteen/purchases", async (req, reply) =>
    reply.code(201).send(await createPurchase(ctxOf(req), keyOf(req), req.body)),
  );
  api.put("/api/v1/canteen/purchases/:id", { schema: { params: IdParam } }, async (req) =>
    updatePurchase(ctxOf(req), keyOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/canteen/purchases/:id/cancel", { schema: { params: IdParam } }, async (req) =>
    cancelPurchase(ctxOf(req), keyOf(req), req.params.id, req.body),
  );
}
