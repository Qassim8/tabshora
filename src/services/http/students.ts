/**
 * Students, guardians and the family registration over HTTP (docs/server/
 * 02-api.md §7.4). Every answer is parsed with the shared schema.
 */
import { z } from "zod";
import {
  DuplicateStudentCheck,
  Guardian,
  GuardianDetail,
  GuardianListItem,
  GuardianLookup,
  GuardianPhoneCheck,
  IdentityExportRow,
  IdentityReport,
  ImportResult,
  ImportRowResult,
  RegisterFamilyResult,
  Student,
  StudentDetail,
  StudentExport,
  StudentGuardian,
  StudentIdentity,
  StudentListItem,
  StudentSensitive,
} from "@/shared/schemas";
import type { GuardiansRepository, StudentsRepository } from "../contracts";
import type { Requester } from "./request";

const page = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.int().nonnegative(),
    page: z.int().min(1),
    pageSize: z.int().min(1),
  });


export function httpStudents(request: Requester): StudentsRepository {
  const send = <T,>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown, headers?: Record<string, string>) =>
    request<T>(path, { method, ...(body === undefined ? {} : { body }), ...(headers ? { headers } : {}) });
  return {
    list: async (p) =>
      page(StudentListItem).parse(
        await request("/v1/students", {
          query: {
            academicYearId: p.academicYearId,
            branchId: p.branchId,
            sectionId: p.sectionId,
            gradeId: p.gradeId,
            stageId: p.stageId,
            gender: p.gender,
            status: p.status,
            standing: p.standing,
            search: p.search,
            page: p.page,
            pageSize: p.pageSize,
            sortBy: p.sortBy,
            sortDir: p.sortDir,
          },
        }),
      ),
    get: async (id) => StudentDetail.parse(await request(`/v1/students/${id}`)),
    getSensitive: async (id) => StudentSensitive.nullable().parse(await request(`/v1/students/${id}/sensitive`)),
    updateSensitive: async (id, input) =>
      StudentSensitive.parse(await send("PUT", `/v1/students/${id}/sensitive`, input)),
    getIdentity: async (id) => StudentIdentity.nullable().parse(await request(`/v1/students/${id}/identity`)),
    updateIdentity: async (id, input) =>
      StudentIdentity.parse(await send("PUT", `/v1/students/${id}/identity`, input)),
    checkDocumentDuplicate: async (input) =>
      DuplicateStudentCheck.parse(await send("POST", "/v1/students/document-check", input)),
    identityReport: async (p) =>
      IdentityReport.parse(await request("/v1/identity-report", { query: { ...p, branchId: p.branchId ?? undefined } })),
    exportIdentity: async (p) =>
      z.array(IdentityExportRow).parse(await send("POST", "/v1/identity-report/export", p)),
    exportAll: async (p) => StudentExport.parse(await send("POST", "/v1/students/export", p)),
    importPreview: async (input) =>
      z.array(ImportRowResult).parse(await send("POST", "/v1/students/import/preview", input)),
    importBatch: async (input) =>
      ImportResult.parse(
        await send("POST", "/v1/students/import", input, { "Idempotency-Key": crypto.randomUUID() }),
      ),
    registerFamily: async (input) =>
      RegisterFamilyResult.parse(
        await send("POST", "/v1/registrations/family", input, { "Idempotency-Key": input.idempotencyKey }),
      ),
    update: async (id, input) => Student.parse(await send("PATCH", `/v1/students/${id}`, input)),
    searchGuardians: async (q) =>
      z.array(Guardian).parse(await request("/v1/guardians/search", { query: { q } })),
    lookupGuardians: async (q) =>
      z.array(GuardianLookup).parse(await request("/v1/guardians/lookup", { query: { q } })),
    checkGuardianPhone: async (phone, branchId) =>
      GuardianPhoneCheck.parse(await send("POST", "/v1/guardians/phone-check", { phone, branchId })),
    checkDuplicateStudent: async (input) =>
      DuplicateStudentCheck.parse(await send("POST", "/v1/students/duplicate-check", input)),
    linkGuardian: async (studentId, input) =>
      StudentGuardian.parse(await send("POST", `/v1/students/${studentId}/guardians`, input)),
    unlinkGuardian: (studentId, guardianId) => send("DELETE", `/v1/students/${studentId}/guardians/${guardianId}`),
    setPayer: (studentId, guardianId) => send("PUT", `/v1/students/${studentId}/payer`, { guardianId }),
  };
}

export function httpGuardians(request: Requester): GuardiansRepository {
  return {
    list: async (p) =>
      page(GuardianListItem).parse(
        await request("/v1/guardians", {
          query: { search: p.search, page: p.page, pageSize: p.pageSize, sortBy: p.sortBy, sortDir: p.sortDir },
        }),
      ),
    get: async (id) => GuardianDetail.parse(await request(`/v1/guardians/${id}`)),
    update: async (id, input) =>
      Guardian.parse(await request(`/v1/guardians/${id}`, { method: "PATCH", body: input })),
  };
}
