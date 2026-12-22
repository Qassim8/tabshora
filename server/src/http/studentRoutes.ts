/**
 * Students, guardians and the family registration (docs/server/02-api.md
 * §7.4). A route only reads the request and calls the service, which checks
 * the permission and the scope itself.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import {
  AddGuardianLinkInput,
  ExportGroup,
  Gender,
  Id,
  IDENTITY_FIELDS,
  IsoDate,
  RegisterFamilyInput,
  StudentStatus,
  UpdateGuardianInput,
  UpdateStudentIdentityInput,
  UpdateStudentInput,
  UpdateStudentSensitiveInput,
} from "@/shared/schemas";
import type { Db } from "../db";
import { idempotencyKeyOf } from "../services/idempotency";
import type { Ctx } from "../services/setup/common";
import * as read from "../services/students/read";
import { exportStudents } from "../services/students/export";
import { exportIdentity, identityReport } from "../services/students/identityReport";
import { importStudents, previewImport } from "../services/students/import";
import { registerFamily } from "../services/students/register";
import * as write from "../services/students/write";

const IdParam = z.object({ id: Id });
const LinkParam = z.object({ id: Id, guardianId: Id });

const paging = {
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
  sortBy: z.string().optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
};

const StudentsQuery = z.object({
  academicYearId: Id,
  branchId: Id.optional(),
  sectionId: Id.optional(),
  gradeId: Id.optional(),
  stageId: Id.optional(),
  gender: Gender.optional(),
  status: StudentStatus.optional(),
  standing: z.string().optional(),
  ...paging,
});
const GuardiansQuery = z.object(paging);
const TextQuery = z.object({ q: z.string().max(200) });
const Document = z.object({
  nationality: z.string().nullable(),
  documentType: z.string().nullable(),
  documentNumber: z.string().nullable(),
  excludeStudentId: Id.optional(),
});

const IdentityScope = {
  academicYearId: Id,
  branchId: Id.nullable().optional().transform((v) => v ?? undefined),
  stageId: Id.optional(),
  gradeId: Id.optional(),
  sectionId: Id.optional(),
  missing: z.enum(IDENTITY_FIELDS).optional(),
  alerts: z.enum(["expired", "expiring", "any"]).optional(),
};
const IdentityQuery = z.object({
  ...IdentityScope,
  ...paging,
  sortBy: z.enum(["fullName", "studentNumber", "grade", "completeness"]).optional(),
});
const IdentityExport = z.object(IdentityScope);
const ExportBody = z.object({
  academicYearId: Id,
  branchId: Id.nullable(),
  search: z.string().optional(),
  stageId: Id.optional(),
  gradeId: Id.optional(),
  sectionId: Id.optional(),
  gender: Gender.optional(),
  status: StudentStatus.optional(),
  standing: z.string().optional(),
  scope: z.enum(["filtered", "all"]),
  groups: z.array(ExportGroup),
});

/** A file of 2000 rows does not fit the 100 KB of other requests. */
const IMPORT_BODY_LIMIT = 3 * 1024 * 1024;

export function registerStudentRoutes(app: FastifyInstance, db: Db, clock: () => Date): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };

  /* ---------- students ---------- */

  api.get(
    "/api/v1/students",
    { config: { branchScoped: true }, schema: { querystring: StudentsQuery } },
    async (req) => read.listStudents(ctxOf(req), req.query),
  );
  api.post("/api/v1/students/export", { schema: { body: ExportBody } }, async (req) =>
    exportStudents(ctxOf(req), req.body),
  );
  // The service validates the file, so its own message reaches the user.
  api.post("/api/v1/students/import/preview", { bodyLimit: IMPORT_BODY_LIMIT }, async (req) =>
    previewImport(ctxOf(req), req.body),
  );
  api.post("/api/v1/students/import", { bodyLimit: IMPORT_BODY_LIMIT }, async (req, reply) =>
    reply.code(201).send(await importStudents(ctxOf(req), idempotencyKeyOf(req.headers["idempotency-key"]), req.body)),
  );
  api.get(
    "/api/v1/identity-report",
    { config: { branchScoped: true }, schema: { querystring: IdentityQuery } },
    async (req) => identityReport(ctxOf(req), req.query),
  );
  api.post("/api/v1/identity-report/export", { schema: { body: IdentityExport } }, async (req) =>
    exportIdentity(ctxOf(req), req.body),
  );
  api.get("/api/v1/students/:id", { schema: { params: IdParam } }, async (req) =>
    read.getStudent(ctxOf(req), req.params.id),
  );
  api.patch("/api/v1/students/:id", { schema: { params: IdParam, body: UpdateStudentInput } }, async (req) =>
    write.updateStudent(ctxOf(req), req.params.id, req.body),
  );
  api.get("/api/v1/students/:id/sensitive", { schema: { params: IdParam } }, async (req, reply) =>
    reply.send(await read.getSensitive(ctxOf(req), req.params.id)),
  );
  api.put(
    "/api/v1/students/:id/sensitive",
    { schema: { params: IdParam, body: UpdateStudentSensitiveInput } },
    async (req) => write.updateSensitive(ctxOf(req), req.params.id, req.body),
  );
  api.get("/api/v1/students/:id/identity", { schema: { params: IdParam } }, async (req, reply) =>
    reply.send(await read.getIdentity(ctxOf(req), req.params.id)),
  );
  api.put(
    "/api/v1/students/:id/identity",
    { schema: { params: IdParam, body: UpdateStudentIdentityInput } },
    async (req) => write.updateIdentity(ctxOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/students/document-check", { schema: { body: Document } }, async (req) =>
    read.checkDocumentDuplicate(ctxOf(req), req.body),
  );
  api.post(
    "/api/v1/students/duplicate-check",
    {
      schema: {
        body: z.object({ fullName: z.string().min(1), birthDate: IsoDate, excludeStudentId: Id.optional() }),
      },
    },
    async (req) => read.checkDuplicateStudent(ctxOf(req), req.body),
  );
  api.post(
    "/api/v1/students/:id/guardians",
    { schema: { params: IdParam, body: AddGuardianLinkInput } },
    async (req, reply) => reply.code(201).send(await write.linkGuardian(ctxOf(req), req.params.id, req.body)),
  );
  api.delete("/api/v1/students/:id/guardians/:guardianId", { schema: { params: LinkParam } }, async (req, reply) => {
    await write.unlinkGuardian(ctxOf(req), req.params.id, req.params.guardianId);
    return reply.code(204).send();
  });
  api.put(
    "/api/v1/students/:id/payer",
    { schema: { params: IdParam, body: z.object({ guardianId: Id }) } },
    async (req, reply) => {
      await write.setPayer(ctxOf(req), req.params.id, req.body.guardianId);
      return reply.code(204).send();
    },
  );

  /* ---------- guardians ---------- */

  api.get("/api/v1/guardians", { schema: { querystring: GuardiansQuery } }, async (req) =>
    read.listGuardians(ctxOf(req), req.query),
  );
  api.get("/api/v1/guardians/search", { schema: { querystring: TextQuery } }, async (req) =>
    read.searchGuardians(ctxOf(req), req.query.q),
  );
  api.get("/api/v1/guardians/lookup", { schema: { querystring: TextQuery } }, async (req) =>
    read.lookupGuardians(ctxOf(req), req.query.q),
  );
  api.post(
    "/api/v1/guardians/phone-check",
    { schema: { body: z.object({ phone: z.string().min(1), branchId: Id.nullable() }) } },
    async (req) => read.checkGuardianPhone(ctxOf(req), req.body.phone, req.body.branchId),
  );
  api.get("/api/v1/guardians/:id", { schema: { params: IdParam } }, async (req) =>
    read.getGuardian(ctxOf(req), req.params.id),
  );
  api.patch("/api/v1/guardians/:id", { schema: { params: IdParam, body: UpdateGuardianInput } }, async (req) =>
    write.updateGuardian(ctxOf(req), req.params.id, req.body),
  );

  /* ---------- registration ---------- */

  api.post("/api/v1/registrations/family", { schema: { body: RegisterFamilyInput } }, async (req, reply) => {
    // The header is the transport's name for the body's own key (§6): they must agree.
    const header = idempotencyKeyOf(req.headers["idempotency-key"]);
    if (header !== req.body.idempotencyKey.toLowerCase())
      throw new AppError("validation", "مفتاح منع التكرار لا يطابق الطلب");
    const res = await registerFamily(ctxOf(req), req.body);
    return reply.code(res.replayed ? 200 : 201).send(res);
  });
}
