/**
 * The expense and accounting routes (docs/server/02-api.md §7.9). They need the
 * accounting module (`cash`); a route only reads the request and calls the service, which
 * checks the permission and the scope. Money writes carry `Idempotency-Key`.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { Id, IsoDate, JournalEntryType } from "@/shared/schemas";
import type { Db } from "../db";
import { requireModule } from "../services/access";
import { accountingOverview, journal } from "../services/cash/accounting";
import {
  cancelExpense,
  createExpense,
  createExpenseCategory,
  deleteExpenseCategory,
  setExpenseCategoryActive,
  updateExpense,
} from "../services/cash/expenses";
import { listExpenseCategories, listExpenses } from "../services/cash/read";
import { idempotencyKeyOf } from "../services/idempotency";
import type { Ctx } from "../services/setup/common";

const IdParam = z.object({ id: Id });
const BranchQuery = z.object({ branchId: Id.nullable().optional().transform((v) => v ?? null) });
const Paging = z.object({
  search: z.string().optional(),
  sortBy: z.string().optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
});
const Between = z.object({ from: IsoDate.optional(), to: IsoDate.optional() });
const branchScoped = { branchScoped: true };

export function registerCashRoutes(app: FastifyInstance, { db, clock }: { db: Db; clock: () => Date }): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    requireModule(app.modules, "cash");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };
  const keyOf = (req: FastifyRequest) => idempotencyKeyOf(req.headers["idempotency-key"]);

  api.get(
    "/api/v1/expenses",
    { config: branchScoped, schema: { querystring: Paging.extend({ ...BranchQuery.shape, ...Between.shape, categoryId: Id.optional() }) } },
    async (req) => listExpenses(ctxOf(req), req.query),
  );
  api.get(
    "/api/v1/journal",
    {
      config: branchScoped,
      schema: { querystring: Paging.extend({ ...BranchQuery.shape, ...Between.shape, type: JournalEntryType.optional(), sourceId: Id.optional() }) },
    },
    async (req) => journal(ctxOf(req), req.query),
  );
  api.get(
    "/api/v1/accounting/overview",
    { config: branchScoped, schema: { querystring: BranchQuery.extend({ from: IsoDate, to: IsoDate }) } },
    async (req) => accountingOverview(ctxOf(req), req.query),
  );
  api.post("/api/v1/expenses", async (req, reply) => reply.code(201).send(await createExpense(ctxOf(req), keyOf(req), req.body)));
  api.put("/api/v1/expenses/:id", { schema: { params: IdParam } }, async (req) =>
    updateExpense(ctxOf(req), keyOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/expenses/:id/cancel", { schema: { params: IdParam } }, async (req) =>
    cancelExpense(ctxOf(req), keyOf(req), req.params.id, req.body),
  );

  api.get("/api/v1/expense-categories", async (req) => listExpenseCategories(ctxOf(req)));
  api.post("/api/v1/expense-categories", async (req, reply) => reply.code(201).send(await createExpenseCategory(ctxOf(req), req.body)));
  api.post(
    "/api/v1/expense-categories/:id/active",
    { schema: { params: IdParam, body: z.object({ active: z.boolean() }) } },
    async (req) => setExpenseCategoryActive(ctxOf(req), req.params.id, req.body.active),
  );
  api.delete("/api/v1/expense-categories/:id", { schema: { params: IdParam } }, async (req, reply) => {
    await deleteExpenseCategory(ctxOf(req), req.params.id);
    return reply.code(204).send();
  });
}
