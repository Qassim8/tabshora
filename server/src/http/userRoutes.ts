/**
 * The user account routes (docs/server/02-api.md §7.10). A route reads the
 * request, calls the service, and drops the cached rights of who was changed.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { Id } from "@/shared/schemas";
import type { Db } from "../db";
import { idempotencyKeyOf } from "../services/idempotency";
import * as users from "../services/users";
import { metaOf } from "./authRoutes";

const IdParam = z.object({ id: Id });
const ActiveBody = z.object({ active: z.boolean() });

export function registerUserRoutes(app: FastifyInstance, db: Db, clock: () => Date): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): users.UsersCtx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id), meta: metaOf(req) };
  };
  const keyOf = (req: FastifyRequest) => idempotencyKeyOf(req.headers["idempotency-key"]);

  api.get("/api/v1/users", async (req) => users.listUsers(ctxOf(req)));

  api.post("/api/v1/users", async (req, reply) =>
    reply.code(201).send(await users.createUser(ctxOf(req), keyOf(req), req.body)),
  );
  api.put("/api/v1/users/:id", { schema: { params: IdParam } }, async (req) => {
    const u = await users.updateUser(ctxOf(req), keyOf(req), req.params.id, req.body);
    app.grants.invalidate(u.id);
    return u;
  });
  api.post("/api/v1/users/:id/active", { schema: { params: IdParam, body: ActiveBody } }, async (req) => {
    const u = await users.setUserActive(ctxOf(req), keyOf(req), req.params.id, req.body.active);
    app.grants.invalidate(u.id);
    return u;
  });
  api.post("/api/v1/users/:id/reset-password", { schema: { params: IdParam } }, async (req) =>
    users.resetUserPassword(ctxOf(req), keyOf(req), req.params.id),
  );
  api.post("/api/v1/users/:id/unlock", { schema: { params: IdParam } }, async (req, reply) => {
    await users.unlockUser(ctxOf(req), keyOf(req), req.params.id);
    return reply.code(204).send();
  });
}
