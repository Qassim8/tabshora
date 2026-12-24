/** Daily attendance (docs/server/02-api.md §7.11, DEC-051). Needs the attendance module. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { Id, IsoDate } from "@/shared/schemas";
import type { Db } from "../db";
import { requireModule } from "../services/access";
import { absences, attendanceDay, attendanceSheet, saveSheet } from "../services/attendance";
import { idempotencyKeyOf } from "../services/idempotency";
import type { Ctx } from "../services/setup/common";

const Scope = z.object({ branchId: Id.nullable().optional().transform((v) => v ?? null), academicYearId: Id });
const branchScoped = { branchScoped: true };

export function registerAttendanceRoutes(app: FastifyInstance, { db, clock }: { db: Db; clock: () => Date }): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    requireModule(app.modules, "attendance");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };

  api.get(
    "/api/v1/attendance/day",
    { config: branchScoped, schema: { querystring: Scope.extend({ date: IsoDate.optional() }) } },
    async (req) => attendanceDay(ctxOf(req), req.query),
  );
  api.get(
    "/api/v1/attendance/absences",
    { config: branchScoped, schema: { querystring: Scope.extend({ from: IsoDate, to: IsoDate }) } },
    async (req) => absences(ctxOf(req), req.query),
  );
  api.get(
    "/api/v1/attendance/sheet",
    { schema: { querystring: z.object({ sectionId: Id, date: IsoDate }) } },
    async (req) => attendanceSheet(ctxOf(req), req.query),
  );
  api.put("/api/v1/attendance/sheet", async (req) =>
    saveSheet(ctxOf(req), idempotencyKeyOf(req.headers["idempotency-key"]), req.body),
  );
}
