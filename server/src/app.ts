import crypto from "node:crypto";
import cookie from "@fastify/cookie";
import { sql } from "kysely";
import Fastify, { LogController, type FastifyInstance } from "fastify";
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { z } from "zod";
import type { Writable } from "node:stream";
import type { Db } from "./db";
import type { Env } from "./env";
import { registerAuthHook } from "./http/authHook";
import type { ModuleKey } from "@/shared/modules";
import { GrantsStore } from "./services/grants";
import { SingleBranch, registerSingleBranch } from "./services/singleBranch";
import { registerDashboardRoutes } from "./http/dashboardRoutes";
import { registerEnrollmentRoutes } from "./http/enrollmentRoutes";
import { createFileStore } from "./files/store";
import { registerAttachmentRoutes } from "./http/attachmentRoutes";
import { registerAttendanceRoutes } from "./http/attendanceRoutes";
import { registerCanteenRoutes } from "./http/canteenRoutes";
import { registerCashRoutes } from "./http/cashRoutes";
import { registerAuthRoutes } from "./http/authRoutes";
import { registerSetupRoutes } from "./http/setupRoutes";
import { registerFeesRoutes } from "./http/feesRoutes";
import { registerPaymentRoutes } from "./http/paymentRoutes";
import { registerPublicRoutes } from "./http/publicRoutes";
import { registerStudentRoutes } from "./http/studentRoutes";
import { registerUserRoutes } from "./http/userRoutes";
import { errorHandler } from "./http/errors";
import { RateLimiter } from "./http/rateLimit";
import { loggerOptions } from "./http/logging";
import { VERSION } from "./version";

export type AppDeps = {
  env: Env;
  /** Answers whether the database is reachable; default: `select 1`. */
  ready?: () => Promise<boolean>;
  db: Db;
  /** Time source; tests move it instead of waiting. */
  clock?: () => Date;
  /** Where log lines go (tests collect them); default stdout. */
  logStream?: Writable;
};

declare module "fastify" {
  interface FastifyInstance {
    /** Product modules on for this installation (ENABLED_MODULES, DEC-040). */
    modules: readonly ModuleKey[];
    /** Grants per user (30 s cache); call `invalidate` after a role change. */
    grants: GrantsStore;
    /** The only active branch, if there is exactly one; `invalidate` after branches change. */
    singleBranch: SingleBranch;
  }
}

export type App = FastifyInstance;

export async function buildApp(deps: AppDeps): Promise<App> {
  const { env } = deps;
  const clock = deps.clock ?? (() => new Date());
  const app = Fastify({
    logger: loggerOptions(env.LOG_LEVEL, deps.logStream),
    logController: new LogController({ disableRequestLogging: true }),
    // The audit log's request_id is a uuid: the request id is one too.
    genReqId: () => crypto.randomUUID(),
    // Behind Caddy on the same machine: trust the proxy for the client IP.
    trustProxy: env.NODE_ENV === "production",
    bodyLimit: 100 * 1024,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  await app.register(cookie);

  const authDeps = { db: deps.db, clock, jwtSecret: env.JWT_SECRET };
  app.decorate("modules", env.ENABLED_MODULES);
  const grants = new GrantsStore(deps.db, clock);
  const singleBranch = new SingleBranch(deps.db);
  app.decorate("grants", grants);
  app.decorate("singleBranch", singleBranch);
  registerAuthHook(app, authDeps, new URL(env.APP_ORIGIN).origin, grants);
  registerSingleBranch(app, singleBranch);
  // One line per request: route template, status, time, user. No url, no body.
  app.addHook("onResponse", async (req, reply) => {
    req.log.info(
      {
        requestId: String(req.id),
        method: req.method,
        route: req.routeOptions.url ?? "unmatched",
        status: reply.statusCode,
        ms: Math.round(reply.elapsedTime),
        userId: req.auth?.userId ?? null,
      },
      "request",
    );
  });
  registerAuthRoutes(
    app,
    authDeps,
    new RateLimiter([{ max: 10, ms: 60_000 }, { max: 100, ms: 3_600_000 }], clock),
  );

  registerSetupRoutes(app, deps.db, clock);
  registerStudentRoutes(app, deps.db, clock);
  registerFeesRoutes(app, deps.db, clock);
  registerPaymentRoutes(app, { db: deps.db, clock, keys: env.RECEIPT_TOKEN_KEYS });
  registerCashRoutes(app, { db: deps.db, clock });
  registerCanteenRoutes(app, { db: deps.db, clock });
  registerAttendanceRoutes(app, { db: deps.db, clock });
  registerDashboardRoutes(app, { db: deps.db, clock });
  registerPublicRoutes(app, { db: deps.db, clock });
  registerEnrollmentRoutes(app, deps.db, clock);
  registerUserRoutes(app, deps.db, clock);
  registerAttachmentRoutes(app, { db: deps.db, clock, files: createFileStore(env.FILES_DIR), secret: env.FILE_URL_SECRET });

  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get(
    "/api/health",
    {
      config: { public: true },
      schema: { response: { 200: z.object({ status: z.literal("ok") }), 503: z.object({ status: z.literal("down") }) } },
    },
    async (_req, reply) => {
      const ping = deps.ready ?? (async () => {
        await sql`select 1`.execute(deps.db);
        return true;
      });
      const ok = await ping().catch(() => false);
      return ok
        ? { status: "ok" as const }
        : reply.code(503).send({ status: "down" as const });
    },
  );

  api.get(
    "/api/version",
    {
      config: { public: true },
      schema: { response: { 200: z.object({ version: z.string(), commit: z.string() }) } },
    },
    async () => ({ version: VERSION, commit: env.COMMIT_SHA }),
  );

  return app;
}
