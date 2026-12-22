/**
 * The part of finance the server has so far (B2-3b): the fees step of the
 * family registration. The rest answers "not available yet" until B2-4/B3.
 */
import { FamilyFeesDraft } from "@/shared/schemas";
import type { FinanceRepository } from "../contracts";
import type { Requester } from "./request";

export const httpFinance = (request: Requester): Partial<FinanceRepository> => ({
  previewFamilyFees: async (p) =>
    FamilyFeesDraft.parse(
      await request("/v1/registration-fees/family-preview", {
        method: "POST",
        body: { guardianId: p.guardianId, children: p.children, academicYearId: p.academicYearId },
      }),
    ),
});
