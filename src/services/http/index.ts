import { AppError } from "@/shared/errors";
import { CurrentUser, LoginResult } from "@/shared/schemas";
import type { Services, SessionRepository } from "../contracts";
import { createRequester, type RequesterDeps } from "./request";
import { httpAttachments } from "./attachments";
import { httpAttendance } from "./attendance";
import { httpCanteen } from "./canteen";
import { httpDashboard } from "./dashboard";
import { httpCash } from "./cash";
import { httpEnrollments } from "./enrollments";
import { httpFinance, httpFinanceSettings, httpPublicReceipts } from "./finance";
import { httpAcademic, httpSchool } from "./setup";
import { httpGuardians, httpStudents } from "./students";
import { httpUsers } from "./users";

/**
 * The API client. The session (B1), the setup, students, finance (B2),
 * receipts (B3-1), cash (B3-2) and users (B4-2) are wired; every other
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

  /** The repository's own methods, and "not available yet" for the others. */
  const partly = (area: string, part: object) =>
    new Proxy(part, {
      get: (target, method) => (method in target ? Reflect.get(target, method) : Reflect.get(notYet(area), method)),
    });

  return new Proxy(
    {
      session,
      school: httpSchool(request),
      academic: httpAcademic(request),
      students: httpStudents(request),
      guardians: httpGuardians(request),
      enrollments: httpEnrollments(request),
      attachments: httpAttachments(request),
      finance: partly("finance", httpFinance(request)),
      financeSettings: httpFinanceSettings(request),
      cash: httpCash(request),
      canteen: httpCanteen(request),
      attendance: httpAttendance(request),
      dashboard: httpDashboard(request),
      publicReceipts: httpPublicReceipts(request),
      users: httpUsers(request),
    } as unknown as Services, {
    get: (target, key) =>
      key in target
        ? Reflect.get(target, key)
        : notYet(String(key)),
  });
}
