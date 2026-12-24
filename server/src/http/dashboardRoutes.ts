/** The figures of «الرئيسية» (docs/server/02-api.md §7.12, DEC-051). */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { Id } from "@/shared/schemas";
import type { Db } from "../db";
import { requireModule } from "../services/access";
import { activityDashboard, moneyDashboard, studentsDashboard } from "../services/dashboard";
import type { Ctx } from "../services/setup/common";

const BranchQuery = z.object({ branchId: Id.nullable().optional().transform((v) => v ?? null) });
const branchScoped = { branchScoped: true };

export function registerDashboardRoutes(app: FastifyInstance, { db, clock }: { db: Db; clock: () => Date }): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };

  api.get("/api/v1/dashboard/money", { config: branchScoped, schema: { querystring: BranchQuery } }, async (req) => {
    const ctx = ctxOf(req);
    requireModule(app.modules, "fees");
    return moneyDashboard(ctx, req.query);
  });
  api.get(
    "/api/v1/dashboard/students",
    { config: branchScoped, schema: { querystring: BranchQuery.extend({ academicYearId: Id }) } },
    async (req) => studentsDashboard(ctxOf(req), req.query),
  );
  api.get("/api/v1/dashboard/activity", { config: branchScoped, schema: { querystring: BranchQuery } }, async (req) =>
    activityDashboard(ctxOf(req), req.query),
  );
}
