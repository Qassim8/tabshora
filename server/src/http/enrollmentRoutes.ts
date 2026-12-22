/**
 * Transfer, withdrawal and re-enrollment (docs/server/02-api.md §7.5). The
 * three writes need `Idempotency-Key` (§6).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { Id, IsoDate, ReenrollStudentInput, TransferStudentInput, WithdrawStudentInput } from "@/shared/schemas";
import type { Db } from "../db";
import { idempotencyKeyOf } from "../services/idempotency";
import type { Ctx } from "../services/setup/common";
import * as lifecycle from "../services/students/lifecycle";

const IdParam = z.object({ id: Id });
const YearQuery = z.object({ academicYearId: Id });
const PreviewQuery = z.object({
  academicYearId: Id,
  kind: z.enum(["transfer", "withdraw"]),
  date: IsoDate,
  targetBranchId: Id.optional(),
});

export function registerEnrollmentRoutes(app: FastifyInstance, db: Db, clock: () => Date): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };
  const keyOf = (req: FastifyRequest) => idempotencyKeyOf(req.headers["idempotency-key"]);

  api.get(
    "/api/v1/students/:id/settlement-preview",
    { schema: { params: IdParam, querystring: PreviewQuery } },
    async (req) =>
      lifecycle.previewSettlement(ctxOf(req), {
        studentId: req.params.id,
        ...req.query,
        targetBranchId: req.query.targetBranchId ?? null,
      }),
  );
  api.post(
    "/api/v1/students/:id/transfer",
    { schema: { params: IdParam, querystring: YearQuery, body: TransferStudentInput } },
    async (req, reply) =>
      reply.code(201).send(await lifecycle.transfer(ctxOf(req), keyOf(req), req.params.id, req.query.academicYearId, req.body)),
  );
  api.post(
    "/api/v1/students/:id/withdraw",
    { schema: { params: IdParam, querystring: YearQuery, body: WithdrawStudentInput } },
    async (req) => lifecycle.withdraw(ctxOf(req), keyOf(req), req.params.id, req.query.academicYearId, req.body),
  );
  api.post(
    "/api/v1/students/:id/reenroll",
    { schema: { params: IdParam, body: ReenrollStudentInput } },
    async (req, reply) =>
      reply.code(201).send(await lifecycle.reenroll(ctxOf(req), keyOf(req), req.params.id, req.body)),
  );
}
