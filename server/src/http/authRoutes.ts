import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { ChangePasswordInput, CurrentUser, LoginResult } from "@/shared/schemas";
import { COOKIE } from "../auth/config";
import { clearSessionCookies, setSessionCookies } from "../auth/cookies";
import { loadCurrentUser } from "../auth/me";
import * as auth from "../auth/service";
import type { AuthDeps, Meta } from "../auth/service";
import type { Db } from "../db";
import { RateLimiter } from "./rateLimit";

const LoginBody = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
});

export const metaOf = (req: FastifyRequest): Meta => ({
  ip: req.ip,
  userAgent: req.headers["user-agent"] ?? null,
});

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: AuthDeps & { db: Db },
  limiter: RateLimiter,
): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const csrfOf = (req: FastifyRequest) => req.cookies[COOKIE.csrf] ?? null;

  api.post(
    "/api/v1/auth/login",
    {
      config: { public: true, csrf: false },
      schema: { body: LoginBody, response: { 200: LoginResult } },
    },
    async (req, reply) => {
      limiter.hit(req.ip);
      const r = await auth.login(deps, req.body, metaOf(req));
      setSessionCookies(reply, r.issued);
      return { userId: r.userId, mustChangePassword: r.mustChangePassword };
    },
  );

  api.post(
    "/api/v1/auth/refresh",
    { config: { public: true } },
    async (req, reply) => {
      const token = req.cookies[COOKIE.refresh];
      if (!token) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
      try {
        const r = await auth.refresh(deps, token, csrfOf(req), metaOf(req));
        setSessionCookies(reply, r.issued);
        return reply.code(204).send();
      } catch (e) {
        clearSessionCookies(reply);
        throw e;
      }
    },
  );

  api.post(
    "/api/v1/auth/logout",
    { config: { allowRestricted: true } },
    async (req, reply) => {
      await auth.logout(deps, req.auth!, metaOf(req));
      clearSessionCookies(reply);
      return reply.code(204).send();
    },
  );

  api.post(
    "/api/v1/auth/change-password",
    { config: { allowRestricted: true }, schema: { body: ChangePasswordInput } },
    async (req, reply) => {
      const r = await auth.changePassword(deps, req.auth!, req.body, metaOf(req));
      setSessionCookies(reply, r.issued);
      return reply.code(204).send();
    },
  );

  api.get(
    "/api/v1/me",
    { config: { allowRestricted: true }, schema: { response: { 200: CurrentUser } } },
    async (req) => loadCurrentUser(deps.db, req.auth!.userId),
  );
}
