/**
 * Transfer, withdrawal and re-enrollment over HTTP (docs/server/02-api.md
 * §7.5). Every write sends a fresh `Idempotency-Key`; the request helper's one
 * retry after a session refresh reuses it, so a change is never applied twice.
 */
import { Enrollment, SettlementPreview } from "@/shared/schemas";
import type { EnrollmentsRepository } from "../contracts";
import type { Requester } from "./request";

const once = () => ({ "Idempotency-Key": crypto.randomUUID() });

export const httpEnrollments = (request: Requester): EnrollmentsRepository => ({
  previewSettlement: async (p) =>
    SettlementPreview.parse(
      await request(`/v1/students/${p.studentId}/settlement-preview`, {
        query: { academicYearId: p.academicYearId, kind: p.kind, date: p.date, targetBranchId: p.targetBranchId },
      }),
    ),
  transfer: async (studentId, academicYearId, input) =>
    Enrollment.parse(
      await request(`/v1/students/${studentId}/transfer`, {
        method: "POST",
        query: { academicYearId },
        body: input,
        headers: once(),
      }),
    ),
  withdraw: async (studentId, academicYearId, input) =>
    Enrollment.parse(
      await request(`/v1/students/${studentId}/withdraw`, {
        method: "POST",
        query: { academicYearId },
        body: input,
        headers: once(),
      }),
    ),
  reenroll: async (studentId, input) =>
    Enrollment.parse(
      await request(`/v1/students/${studentId}/reenroll`, { method: "POST", body: input, headers: once() }),
    ),
});
