import { AppError } from "@/shared/errors";
import { CurrentUser, LoginResult } from "@/shared/schemas";
import type { Services, SessionRepository } from "../contracts";
import { createRequester, type RequesterDeps } from "./request";

/**
 * The API client. Only the session is wired so far (B1); every other
 * repository answers "not available yet" until its server task lands (B2+).
 */
export function createHttpServices(
  baseUrl: string,
  /** Tests: an in-process fetch and cookie reader. */
  deps: Omit<RequesterDeps, "baseUrl"> = {},
): Services {
  const request = createRequester({ baseUrl, ...deps });

  const session: SessionRepository = {
    me: async () => CurrentUser.parse(await request("/v1/me")),
    listDemoUsers: () => Promise.resolve([]),
    login: async (input) =>
      LoginResult.parse(
        await request("/v1/auth/login", { method: "POST", body: input, noRefresh: true }),
      ),
    logout: () => request("/v1/auth/logout", { method: "POST", noRefresh: true }),
    changePassword: (input) =>
      request("/v1/auth/change-password", { method: "POST", body: input }),
  };

  const notYet = (area: string) =>
    new Proxy(
      {},
      {
        get: (_t, method) => () =>
          Promise.reject(
            new AppError(
              "network",
              `«${area}.${String(method)}» غير متاحة بعد عبر الخادم`,
            ),
          ),
      },
    );

  return new Proxy({ session } as unknown as Services, {
    get: (target, key) =>
      key in target
        ? Reflect.get(target, key)
        : notYet(String(key)),
  });
}
