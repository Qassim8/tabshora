/**
 * What answers without a session (docs/server/02-api.md §8): the check of a
 * receipt by the code in its QR. Limited per address and as a whole; never
 * cached, indexed or passed on as a referrer. The access log keeps the route's
 * template, so the code is never written there.
 */
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db";
import { requireModule } from "../services/access";
import { verifyReceipt } from "../services/payments/public";
import { RateLimiter } from "./rateLimit";

const MINUTE = 60_000;
const DAY = 86_400_000;

export function registerPublicRoutes(app: FastifyInstance, { db, clock }: { db: Db; clock: () => Date }): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const perAddress = new RateLimiter([{ max: 20, ms: MINUTE }, { max: 200, ms: DAY }], clock);
  const everyone = new RateLimiter([{ max: 2000, ms: MINUTE }], clock);

  api.get(
    "/api/v1/public/receipts/:token",
    { config: { public: true }, schema: { params: z.object({ token: z.string() }) } },
    async (req, reply) => {
      // First, so a refusal carries them too.
      reply.header("cache-control", "no-store").header("x-robots-tag", "noindex").header("referrer-policy", "no-referrer");
      perAddress.hit(req.ip);
      everyone.hit("all");
      requireModule(app.modules, "fees");
      return verifyReceipt(db, req.params.token);
    },
  );
}
