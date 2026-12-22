/**
 * Transfer, withdrawal and re-enrollment over HTTP (docs/server/02-api.md
 * §7.5). Every write sends the form's key as `Idempotency-Key`, so a retry never
 * applies a change twice.
 */
import { Enrollment, SettlementPreview } from "@/shared/schemas";
import type { EnrollmentsRepository, IdempotencyKey } from "../contracts";
import type { Requester } from "./request";

const once = (key: IdempotencyKey) => ({ "Idempotency-Key": key });

export const httpEnrollments = (request: Requester): EnrollmentsRepository => ({
  previewSettlement: async (p) =>
    SettlementPreview.parse(
      await request(`/v1/students/${p.studentId}/settlement-preview`, {
        query: { academicYearId: p.academicYearId, kind: p.kind, date: p.date, targetBranchId: p.targetBranchId },
      }),
    ),
  transfer: async (studentId, academicYearId, input, key) =>
    Enrollment.parse(
      await request(`/v1/students/${studentId}/transfer`, {
        method: "POST",
        query: { academicYearId },
        body: input,
        headers: once(key),
      }),
    ),
  withdraw: async (studentId, academicYearId, input, key) =>
    Enrollment.parse(
      await request(`/v1/students/${studentId}/withdraw`, {
        method: "POST",
        query: { academicYearId },
        body: input,
        headers: once(key),
      }),
    ),
  reenroll: async (studentId, input, key) =>
    Enrollment.parse(
      await request(`/v1/students/${studentId}/reenroll`, { method: "POST", body: input, headers: once(key) }),
    ),
});
