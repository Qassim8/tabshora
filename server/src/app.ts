import Fastify, { type FastifyInstance } from "fastify";
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { z } from "zod";
import type { Env } from "./env";
import { errorHandler } from "./http/errors";
import { VERSION } from "./version";

export type AppDeps = {
  env: Env;
  /** Answers whether the database is reachable (wired in B1-2). */
  ready?: () => Promise<boolean>;
};

export type App = FastifyInstance;

export async function buildApp(deps: AppDeps): Promise<App> {
  const { env } = deps;
  const app = Fastify({
    logger: env.LOG_LEVEL === "silent" ? false : { level: env.LOG_LEVEL },
    // Behind Caddy on the same machine: trust the proxy for the client IP.
    trustProxy: env.NODE_ENV === "production",
    bodyLimit: 100 * 1024,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);

  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get(
    "/api/health",
    {
      schema: { response: { 200: z.object({ status: z.literal("ok") }), 503: z.object({ status: z.literal("down") }) } },
    },
    async (_req, reply) => {
      const ok = deps.ready ? await deps.ready().catch(() => false) : true;
      return ok
        ? { status: "ok" as const }
        : reply.code(503).send({ status: "down" as const });
    },
  );

  api.get(
    "/api/version",
    {
      schema: { response: { 200: z.object({ version: z.string(), commit: z.string() }) } },
    },
    async () => ({ version: VERSION, commit: env.COMMIT_SHA }),
  );

  return app;
}
