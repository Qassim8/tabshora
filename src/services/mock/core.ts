import type { CurrentUser } from "@/shared/schemas";
import { matchesSearch } from "@/shared/text";
import { allows } from "@/shared/permissions";
import { matchLogin } from "@/shared/login";
import { changeOwnPassword } from "@/mocks/ops/users";
import { AppError } from "@/shared/errors";
import type {
  AcademicRepository,
  SchoolRepository,
  SessionRepository,
} from "../contracts";
import { byNumber, byText, page, type Kernel } from "./kernel";
import { sectionListItems } from "./readModels";
import { academicAdmin, schoolAdmin } from "./setup";

export function mockSession(k: Kernel): SessionRepository {
  return {
    me: () =>
      k.run((): CurrentUser => {
        const { user, grants } = k.actor();
        const db = k.db();
        const roleIds = new Set(
          db.userRoles.filter((r) => r.userId === user.id).map((r) => r.roleId),
        );
        return {
          user,
          roles: db.roles.filter((r) => roleIds.has(r.id)),
          grants,
          mustChangePassword: db.mustChangePassword.includes(user.id),
        };
      }),
    listDemoUsers: () =>
      k.run(() => {
        const db = k.db();
        return db.users
          .filter((u) => u.isActive)
          .map((u) => {
            const roleIds = new Set(
              db.userRoles
                .filter((r) => r.userId === u.id)
                .map((r) => r.roleId),
            );
            const roles = db.roles.filter((r) => roleIds.has(r.id));
            return {
              id: u.id,
              fullName: u.fullName,
              email: u.email,
              roleNames: roles.map((r) => r.name),
              roleKeys: roles.map((r) => r.key),
            };
          });
      }),
    login: ({ email }) =>
      k.run(() => {
        const db = k.db();
        const found = matchLogin(db.users, email);
        if (!found.ok) throw new AppError("unauthenticated", found.message);
        const user = db.users.find((u) => u.id === found.id);
        if (user) user.lastLoginAt = k.now().toISOString();
        return {
          userId: found.id,
          mustChangePassword: db.mustChangePassword.includes(found.id),
        };
      }),
    // The demo keeps the acting user in the browser: leaving is the UI's job.
    logout: () => k.run(() => undefined),
    changePassword: (input) =>
      k.run(() => {
        k.actor();
        k.transaction(() => changeOwnPassword(k.opContext(), input));
      }),
  };
}

export function mockSchool(k: Kernel): SchoolRepository {
  return {
    ...schoolAdmin(k),
    getSettings: () =>
      k.run(() => {
        k.actor();
        return k.db().school;
      }),
    listCurrencies: () =>
      k.run(() => {
        k.actor();
        return k.db().currencies;
      }),
    listBranches: () =>
      k.run(() => {
        const f = k.access("view", "branches");
        const db = k.db();
        // Section/route-scoped users see the branches those belong to.
        const viaSections = new Set(
          db.sections
            .filter((s) => f.sectionIds.has(s.id))
            .map((s) => s.branchId),
        );
        const viaRoutes = new Set(
          db.transportRoutes
            .filter((r) => f.routeIds.has(r.id))
            .map((r) => r.branchId),
        );
        return db.branches.filter(
          (b) =>
            b.archivedAt === null &&
            (allows(f, { branchId: b.id }) ||
              viaSections.has(b.id) ||
              viaRoutes.has(b.id)),
        );
      }),
    listExchangeRates: () =>
      k.run(() => {
        k.actor();
        return k.db().exchangeRates;
      }),
  };
}

export function mockAcademic(k: Kernel): AcademicRepository {
  return {
    ...academicAdmin(k),
    listTerms: () =>
      k.run(() => {
        k.actor();
        return [...k.db().terms].sort(
          (a, b) =>
            a.academicYearId.localeCompare(b.academicYearId) ||
            a.order - b.order,
        );
      }),
    listYears: () =>
      k.run(() => {
        k.actor();
        return [...k.db().academicYears].sort((a, b) =>
          b.startDate.localeCompare(a.startDate),
        );
      }),
    listStages: () =>
      k.run(() => {
        k.actor();
        return k.db().stages.filter((s) => s.archivedAt === null);
      }),
    listGrades: () =>
      k.run(() => {
        k.actor();
        return k.db().grades.filter((g) => g.archivedAt === null);
      }),
    listSections: (params) =>
      k.run(() => {
        const f = k.access("view", "academic");
        const rows = sectionListItems(k.db(), params.academicYearId).filter(
          (s) =>
            s.archivedAt === null &&
            allows(f, { branchId: s.branchId, sectionId: s.id }) &&
            (params.branchId === null || s.branchId === params.branchId) &&
            (!params.gradeId || s.gradeId === params.gradeId) &&
            matchesSearch(
              params.search ?? "",
              s.name,
              s.gradeName,
              s.homeroomName,
              s.room,
            ),
        );
        const byGrade = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
          a.gradeOrder - b.gradeOrder || a.name.localeCompare(b.name, "ar");
        return page(
          rows,
          { sortBy: "grade", ...params },
          {
            name: byText((s) => s.name),
            grade: byGrade,
            activeCount: byNumber((s) => s.activeCount),
          },
        );
      }),
  };
}
