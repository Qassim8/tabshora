/**
 * Finance over HTTP (docs/server/02-api.md §7.7), without the payments: those
 * answer "not available yet" until B3. Every answer is parsed with the shared
 * schema, and each write gets a fresh Idempotency-Key (the contracts carry
 * none; the sheets block a second submit themselves).
 */
import { z } from "zod";
import {
  Charge,
  ChargeAdjustment,
  DiscountPreset,
  FamilyDetail,
  FamilyFeesDraft,
  FamilyListItem,
  FeeItem,
  FinancePolicy,
  MessageTemplates,
  MonthCollection,
  paginated,
  PaymentSchedule,
  PriceListApplyRow,
  PriceListEntry,
  StudentAccount,
  StudentFeesDraft,
} from "@/shared/schemas";
import type { FinanceRepository, FinanceSettingsRepository } from "../contracts";
import type { Requester } from "./request";

const sender = (request: Requester) => <T,>(method: "POST" | "PUT", path: string, body?: unknown) =>
  request<T>(path, {
    method,
    ...(body === undefined ? {} : { body }),
    headers: { "Idempotency-Key": crypto.randomUUID() },
  });

const Counts = z.object({
  all: z.number(),
  overdue: z.number(),
  remaining: z.number(),
  paid: z.number(),
});

export const httpFinance = (request: Requester): Partial<FinanceRepository> => {
  const write = sender(request);
  return {
    getStudentAccount: async (studentId, academicYearId) =>
      StudentAccount.parse(await request(`/v1/students/${studentId}/account`, { query: { academicYearId } })),
    listFamilies: async (p) =>
      paginated(FamilyListItem).parse(
        await request("/v1/families", {
          query: {
            academicYearId: p.academicYearId,
            branchId: p.branchId,
            search: p.search,
            filter: p.filter,
            sortBy: p.sortBy,
            sortDir: p.sortDir,
            page: p.page,
            pageSize: p.pageSize,
          },
        }),
      ),
    countFamilies: async (p) =>
      Counts.parse(
        await request("/v1/families/counts", {
          query: { academicYearId: p.academicYearId, branchId: p.branchId, search: p.search },
        }),
      ),
    monthCollection: async (p) => MonthCollection.parse(await request("/v1/month-collection", { query: p })),
    recordReminder: async (familyAccountId) =>
      z.object({ at: z.string() }).parse(await write("POST", `/v1/families/${familyAccountId}/reminders`)),
    familyOfGuardian: async (guardianId) =>
      z
        .array(z.object({ familyAccountId: z.string(), guardianName: z.string() }))
        .parse(await request(`/v1/guardians/${guardianId}/families`)),
    getFamily: async (id, academicYearId) =>
      FamilyDetail.parse(await request(`/v1/families/${id}`, { query: { academicYearId } })),
    getStudentFeesDraft: async (studentId, academicYearId) =>
      StudentFeesDraft.parse(await request(`/v1/students/${studentId}/fees-draft`, { query: { academicYearId } })),
    previewRegistrationFees: async (p) =>
      StudentFeesDraft.parse(
        await request("/v1/registration-fees/preview", {
          query: {
            sectionId: p.sectionId,
            payerGuardianId: p.payerGuardianId,
            birthDate: p.birthDate,
            academicYearId: p.academicYearId,
          },
        }),
      ),
    previewFamilyFees: async (p) =>
      FamilyFeesDraft.parse(
        await request("/v1/registration-fees/family-preview", {
          method: "POST",
          body: { guardianId: p.guardianId, children: p.children, academicYearId: p.academicYearId },
        }),
      ),
    setStudentFees: async (input) =>
      z.object({ familyAccountId: z.string() }).parse(await write("PUT", `/v1/students/${input.studentId}/fees`, input)),
    addDiscount: async (input) => ChargeAdjustment.parse(await write("POST", "/v1/discounts", input)),
    applySuggestedDiscount: async (input) =>
      ChargeAdjustment.parse(await write("POST", "/v1/discount-suggestions/apply", input)),
    dismissSuggestedDiscount: async (input) => {
      await write("POST", "/v1/discount-suggestions/dismiss", input);
    },
    cancelCharge: async (id, input) => Charge.parse(await write("POST", `/v1/charges/${id}/cancel`, input)),
    saveSchedule: async (input) => PaymentSchedule.parse(await write("PUT", "/v1/schedules", input)),
    addOpeningBalance: async (input) => Charge.parse(await write("POST", "/v1/opening-balances", input)),
    changePayer: async (studentId, input) => {
      await write("POST", `/v1/students/${studentId}/payer-change`, input);
    },
    applyWithdrawalWaiver: async (enrollmentId) => {
      await write("POST", `/v1/enrollments/${enrollmentId}/withdrawal-waiver`);
    },
    listDiscountPresets: async () => z.array(DiscountPreset).parse(await request("/v1/discount-presets")),
    previewPriceListApply: async (p) =>
      z
        .array(PriceListApplyRow)
        .parse(
          await request("/v1/price-list/apply-preview", {
            query: { academicYearId: p.academicYearId, branchId: p.branchId },
          }),
        ),
    applyPriceList: async (input) =>
      z.object({ applied: z.number() }).parse(await write("POST", "/v1/price-list/apply", input)),
  };
};

const Settings = z.object({
  feeItems: z.array(FeeItem),
  presets: z.array(DiscountPreset),
  policy: FinancePolicy,
  templates: MessageTemplates,
  roles: z.array(z.object({ key: z.string(), name: z.string() })),
});

export const httpFinanceSettings = (request: Requester): FinanceSettingsRepository => {
  const write = sender(request);
  return {
    get: async () => Settings.parse(await request("/v1/finance-settings")),
    getPriceList: async (academicYearId, branchId) =>
      z.array(PriceListEntry).parse(await request("/v1/price-list", { query: { academicYearId, branchId } })),
    savePriceList: async (input) => z.array(PriceListEntry).parse(await write("PUT", "/v1/price-list", input)),
    copyPriceList: async (input) =>
      z.object({ copied: z.number() }).parse(await write("POST", "/v1/price-list/copy", input)),
    saveFeeItem: async (id, input) =>
      FeeItem.parse(await write(id ? "PUT" : "POST", id ? `/v1/fee-items/${id}` : "/v1/fee-items", input)),
    archiveFeeItem: async (id) => FeeItem.parse(await write("POST", `/v1/fee-items/${id}/archive`)),
    saveDiscountPreset: async (id, input) =>
      DiscountPreset.parse(
        await write(id ? "PUT" : "POST", id ? `/v1/discount-presets/${id}` : "/v1/discount-presets", input),
      ),
    archiveDiscountPreset: async (id) =>
      DiscountPreset.parse(await write("POST", `/v1/discount-presets/${id}/archive`)),
    updatePolicy: async (policy) => FinancePolicy.parse(await write("PUT", "/v1/finance-policy", policy)),
    updateMessageTemplates: async (input) =>
      MessageTemplates.parse(await write("PUT", "/v1/message-templates", input)),
  };
};
