/**
 * School, branches and the academic structure (docs/server/02-api.md §7.2,
 * §7.3). A route only reads the request, builds the per-request context and
 * calls the service, which checks the permission and the scope itself.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import {
  AcademicYearInput,
  AddSectionsInput,
  BranchInput,
  CopySectionsInput,
  GradeInput,
  Id,
  SectionInput,
  StageInput,
  UpdateSchoolInput,
  UpdateSectionInput,
} from "@/shared/schemas";
import type { Db } from "../db";
import * as academic from "../services/setup/academic";
import type { Ctx } from "../services/setup/common";
import * as school from "../services/setup/school";

const IdParam = z.object({ id: Id });
const Direction = z.object({ direction: z.enum(["up", "down"]) });

/** `?branchId=` is optional (single-branch mode fills it); `all` is not a value, absence is. */
const SectionsQuery = z.object({
  academicYearId: Id,
  branchId: Id.optional(),
  gradeId: Id.optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
  sortBy: z.string().optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
});

export function registerSetupRoutes(app: FastifyInstance, db: Db, clock: () => Date): void {
  const api = app.withTypeProvider<ZodTypeProvider>();

  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };

  /* ---------- school and branches ---------- */

  api.get("/api/v1/school", async (req) => {
    ctxOf(req);
    return school.getSettings(db, app.modules);
  });
  api.put("/api/v1/school", { schema: { body: UpdateSchoolInput } }, async (req) =>
    school.updateSettings(ctxOf(req), req.body),
  );
  api.get("/api/v1/currencies", async (req) => {
    ctxOf(req);
    return school.listCurrencies(db);
  });
  api.get("/api/v1/branches", async (req) => school.listBranches(ctxOf(req)));
  api.get("/api/v1/exchange-rates", async (req) => {
    ctxOf(req);
    return school.listExchangeRates(db);
  });
  api.get("/api/v1/setup/facts", async (req) => school.getSetupFacts(ctxOf(req)));
  api.get("/api/v1/school/currency-locked", async (req) => school.isCurrencyLocked(ctxOf(req)));
  api.get("/api/v1/admin/branches", async (req) => school.listAllBranches(ctxOf(req)));

  api.post("/api/v1/branches", { schema: { body: BranchInput } }, async (req, reply) => {
    const b = await school.createBranch(ctxOf(req), req.body);
    app.singleBranch.invalidate();
    return reply.code(201).send(b);
  });
  api.put("/api/v1/branches/:id", { schema: { params: IdParam, body: BranchInput } }, async (req) => {
    const b = await school.updateBranch(ctxOf(req), req.params.id, req.body);
    app.singleBranch.invalidate();
    return b;
  });
  api.post("/api/v1/branches/:id/archive", { schema: { params: IdParam } }, async (req) => {
    const b = await school.archiveBranch(ctxOf(req), req.params.id);
    app.singleBranch.invalidate();
    return b;
  });
  api.post("/api/v1/branches/:id/restore", { schema: { params: IdParam } }, async (req) => {
    const b = await school.restoreBranch(ctxOf(req), req.params.id);
    app.singleBranch.invalidate();
    return b;
  });

  /* ---------- years ---------- */

  api.get("/api/v1/years", async (req) => {
    ctxOf(req);
    return academic.listYears(db);
  });
  api.get("/api/v1/terms", async (req) => {
    ctxOf(req);
    return academic.listTerms(db);
  });
  api.post("/api/v1/years", { schema: { body: AcademicYearInput } }, async (req, reply) =>
    reply.code(201).send(await academic.createYear(ctxOf(req), req.body)),
  );
  api.put("/api/v1/years/:id", { schema: { params: IdParam, body: AcademicYearInput } }, async (req) =>
    academic.updateYear(ctxOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/years/:id/set-current", { schema: { params: IdParam } }, async (req) =>
    academic.setCurrentYear(ctxOf(req), req.params.id),
  );
  api.post("/api/v1/years/:id/archive", { schema: { params: IdParam } }, async (req) =>
    academic.archiveYear(ctxOf(req), req.params.id),
  );

  /* ---------- stages and grades ---------- */

  api.get("/api/v1/stages", async (req) => {
    ctxOf(req);
    return academic.listStages(db);
  });
  api.get("/api/v1/grades", async (req) => {
    ctxOf(req);
    return academic.listGrades(db);
  });
  api.get("/api/v1/structure", async (req) => academic.structure(ctxOf(req)));
  api.post("/api/v1/structure/apply-template", async (req) => academic.applyStructureTemplate(ctxOf(req)));

  api.post("/api/v1/stages", { schema: { body: StageInput } }, async (req, reply) =>
    reply.code(201).send(await academic.createStage(ctxOf(req), req.body)),
  );
  api.patch("/api/v1/stages/:id", { schema: { params: IdParam, body: StageInput } }, async (req) =>
    academic.renameStage(ctxOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/stages/:id/move", { schema: { params: IdParam, body: Direction } }, async (req, reply) => {
    await academic.moveStage(ctxOf(req), req.params.id, req.body.direction);
    return reply.code(204).send();
  });
  api.delete("/api/v1/stages/:id", { schema: { params: IdParam } }, async (req, reply) => {
    await academic.deleteStage(ctxOf(req), req.params.id);
    return reply.code(204).send();
  });
  api.post("/api/v1/stages/:id/archive", { schema: { params: IdParam } }, async (req, reply) => {
    await academic.archiveStage(ctxOf(req), req.params.id);
    return reply.code(204).send();
  });

  api.post("/api/v1/grades", { schema: { body: GradeInput } }, async (req, reply) =>
    reply.code(201).send(await academic.createGrade(ctxOf(req), req.body)),
  );
  api.patch(
    "/api/v1/grades/:id",
    { schema: { params: IdParam, body: StageInput } },
    async (req) => academic.renameGrade(ctxOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/grades/:id/move", { schema: { params: IdParam, body: Direction } }, async (req, reply) => {
    await academic.moveGrade(ctxOf(req), req.params.id, req.body.direction);
    return reply.code(204).send();
  });
  api.delete("/api/v1/grades/:id", { schema: { params: IdParam } }, async (req, reply) => {
    await academic.deleteGrade(ctxOf(req), req.params.id);
    return reply.code(204).send();
  });
  api.post("/api/v1/grades/:id/archive", { schema: { params: IdParam } }, async (req, reply) => {
    await academic.archiveGrade(ctxOf(req), req.params.id);
    return reply.code(204).send();
  });

  /* ---------- sections ---------- */

  api.get(
    "/api/v1/sections",
    { config: { branchScoped: true }, schema: { querystring: SectionsQuery } },
    async (req) => academic.listSections(ctxOf(req), req.query),
  );
  api.post(
    "/api/v1/sections",
    { config: { branchScoped: true }, schema: { body: SectionInput } },
    async (req, reply) => reply.code(201).send(await academic.createSection(ctxOf(req), req.body)),
  );
  api.patch("/api/v1/sections/:id", { schema: { params: IdParam, body: UpdateSectionInput } }, async (req) =>
    academic.updateSection(ctxOf(req), req.params.id, req.body),
  );
  api.post(
    "/api/v1/sections/batch",
    { config: { branchScoped: true }, schema: { body: AddSectionsInput } },
    async (req, reply) => reply.code(201).send(await academic.addSections(ctxOf(req), req.body)),
  );
  api.post(
    "/api/v1/sections/copy",
    { config: { branchScoped: true }, schema: { body: CopySectionsInput } },
    async (req) => academic.copySections(ctxOf(req), req.body),
  );
  api.post("/api/v1/sections/:id/archive", { schema: { params: IdParam } }, async (req) =>
    academic.archiveSection(ctxOf(req), req.params.id),
  );
  api.delete("/api/v1/sections/:id", { schema: { params: IdParam } }, async (req, reply) => {
    await academic.deleteSection(ctxOf(req), req.params.id);
    return reply.code(204).send();
  });
}
