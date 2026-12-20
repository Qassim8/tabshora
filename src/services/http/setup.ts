/**
 * School, branches and the academic structure over HTTP (docs/server/02-api.md
 * §7.2, §7.3). Every answer is parsed with the shared schema, so a server that
 * drifts from the contract fails here, in the tests, not on a screen.
 */
import { z } from "zod";
import {
  AcademicYear,
  BranchAdminItem,
  Branch,
  Currency,
  ExchangeRate,
  Grade,
  SchoolSettings,
  Section,
  SectionListItem,
  SetupFacts,
  Stage,
  StageAdminItem,
  Term,
} from "@/shared/schemas";
import type { AcademicRepository, SchoolRepository } from "../contracts";
import type { Requester } from "./request";

const list = <T extends z.ZodType>(item: T) => z.array(item);

export function httpSchool(request: Requester): SchoolRepository {
  const post = (path: string) => request(path, { method: "POST" });
  return {
    getSettings: async () => SchoolSettings.parse(await request("/v1/school")),
    listCurrencies: async () => list(Currency).parse(await request("/v1/currencies")),
    listBranches: async () => list(Branch).parse(await request("/v1/branches")),
    listExchangeRates: async () => list(ExchangeRate).parse(await request("/v1/exchange-rates")),
    getSetupFacts: async () => SetupFacts.parse(await request("/v1/setup/facts")),
    updateSettings: async (input) =>
      SchoolSettings.parse(await request("/v1/school", { method: "PUT", body: input })),
    isCurrencyLocked: async () => z.boolean().parse(await request("/v1/school/currency-locked")),
    listAllBranches: async () => list(BranchAdminItem).parse(await request("/v1/admin/branches")),
    createBranch: async (input) => Branch.parse(await request("/v1/branches", { method: "POST", body: input })),
    updateBranch: async (id, input) =>
      Branch.parse(await request(`/v1/branches/${id}`, { method: "PUT", body: input })),
    archiveBranch: async (id) => Branch.parse(await post(`/v1/branches/${id}/archive`)),
    restoreBranch: async (id) => Branch.parse(await post(`/v1/branches/${id}/restore`)),
  };
}

const PagedSections = z.object({
  items: z.array(SectionListItem),
  total: z.int().nonnegative(),
  page: z.int().min(1),
  pageSize: z.int().min(1),
});

export function httpAcademic(request: Requester): AcademicRepository {
  const post = (path: string, body?: unknown) =>
    request(path, { method: "POST", ...(body === undefined ? {} : { body }) });
  return {
    listYears: async () => list(AcademicYear).parse(await request("/v1/years")),
    listTerms: async () => list(Term).parse(await request("/v1/terms")),
    listStages: async () => list(Stage).parse(await request("/v1/stages")),
    listGrades: async () => list(Grade).parse(await request("/v1/grades")),
    listSections: async (params) =>
      PagedSections.parse(
        await request("/v1/sections", {
          query: {
            academicYearId: params.academicYearId,
            branchId: params.branchId,
            gradeId: params.gradeId,
            search: params.search,
            page: params.page,
            pageSize: params.pageSize,
            sortBy: params.sortBy,
            sortDir: params.sortDir,
          },
        }),
      ),

    createYear: async (input) => AcademicYear.parse(await post("/v1/years", input)),
    updateYear: async (id, input) =>
      AcademicYear.parse(await request(`/v1/years/${id}`, { method: "PUT", body: input })),
    setCurrentYear: async (id) => AcademicYear.parse(await post(`/v1/years/${id}/set-current`)),
    archiveYear: async (id) => AcademicYear.parse(await post(`/v1/years/${id}/archive`)),

    structure: async () => list(StageAdminItem).parse(await request("/v1/structure")),
    applyStructureTemplate: async () =>
      list(StageAdminItem).parse(await post("/v1/structure/apply-template")),
    createStage: async (input) => Stage.parse(await post("/v1/stages", input)),
    renameStage: async (id, input) =>
      Stage.parse(await request(`/v1/stages/${id}`, { method: "PATCH", body: input })),
    moveStage: (id, direction) => post(`/v1/stages/${id}/move`, { direction }),
    deleteStage: (id) => request(`/v1/stages/${id}`, { method: "DELETE" }),
    archiveStage: (id) => post(`/v1/stages/${id}/archive`),
    createGrade: async (input) => Grade.parse(await post("/v1/grades", input)),
    renameGrade: async (id, input) =>
      Grade.parse(await request(`/v1/grades/${id}`, { method: "PATCH", body: input })),
    moveGrade: (id, direction) => post(`/v1/grades/${id}/move`, { direction }),
    deleteGrade: (id) => request(`/v1/grades/${id}`, { method: "DELETE" }),
    archiveGrade: (id) => post(`/v1/grades/${id}/archive`),

    createSection: async (input) => Section.parse(await post("/v1/sections", input)),
    updateSection: async (id, input) =>
      Section.parse(await request(`/v1/sections/${id}`, { method: "PATCH", body: input })),
    addSections: async (input) => list(Section).parse(await post("/v1/sections/batch", input)),
    copySections: async (input) =>
      z.object({ created: z.int(), skipped: z.int() }).parse(await post("/v1/sections/copy", input)),
    archiveSection: async (id) => Section.parse(await post(`/v1/sections/${id}/archive`)),
    deleteSection: (id) => request(`/v1/sections/${id}`, { method: "DELETE" }),
  };
}
