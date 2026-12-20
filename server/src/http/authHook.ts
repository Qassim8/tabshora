import type { FastifyInstance } from "fastify";
import { AppError } from "@/shared/errors";
import { COOKIE } from "../auth/config";
import { authenticate, type AuthDeps, type AuthState } from "../auth/service";
import { checkCsrf } from "./csrf";

declare module "fastify" {
  interface FastifyRequest {
    /** Set for every non-public route: the session behind the request. */
    auth: AuthState | null;
  }
  interface FastifyContextConfig {
    /** No session needed (sign-in, refresh, health, the public receipt). */
    public?: boolean;
    /** Open to an account that still has a temporary password. */
    allowRestricted?: boolean;
    /** false: skip the double-submit token (sign-in only). */
    csrf?: boolean;
  }
}

/**
 * Default deny: every route needs a session unless it says `public`, and a
 * temporary password opens nothing but the routes that say `allowRestricted`
 * (docs/server/02-api.md §2, 03-auth-security.md §3). CSRF runs first.
 */
export function registerAuthHook(
  app: FastifyInstance,
  deps: AuthDeps,
  appOrigin: string,
): void {
  app.decorateRequest("auth", null);
  app.addHook("onRequest", async (req) => {
    const cfg = req.routeOptions.config ?? {};
    checkCsrf(req, appOrigin, cfg.csrf !== false);
    if (cfg.public) return;
    const token = req.cookies[COOKIE.access];
    const state = token ? await authenticate(deps, token) : null;
    if (!state) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    if (state.mustChangePassword && !cfg.allowRestricted)
      throw new AppError(
        "password_change_required",
        "اختر كلمة مرور جديدة قبل المتابعة",
      );
    req.auth = state;
  });
}
