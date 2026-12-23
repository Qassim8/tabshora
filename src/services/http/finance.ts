/**
 * Finance over HTTP (docs/server/02-api.md §7.7) and its payments. Every
 * answer is parsed with the shared schema, and each write sends the form's key
 * as its Idempotency-Key.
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
  Payment,
  PaymentDraft,
  PaymentListResult,
  PaymentRefund,
  paginated,
  PaymentSchedule,
  PriceListApplyRow,
  PriceListEntry,
  ReceiptVerification,
  ReceiptView,
  StudentAccount,
  StudentFeesDraft,
} from "@/shared/schemas";
import type { FinanceRepository, FinanceSettingsRepository, IdempotencyKey, PublicReceiptsRepository } from "../contracts";
import type { Requester } from "./request";

const sender =
  (request: Requester) =>
  <T,>(method: "POST" | "PUT", path: string, key: IdempotencyKey, body?: unknown) =>
    request<T>(path, {
      method,
      ...(body === undefined ? {} : { body }),
      headers: { "Idempotency-Key": key },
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
    recordReminder: async (familyAccountId, key) =>
      z.object({ at: z.string() }).parse(await write("POST", `/v1/families/${familyAccountId}/reminders`, key)),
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
    setStudentFees: async (input, key) =>
      z.object({ familyAccountId: z.string() }).parse(await write("PUT", `/v1/students/${input.studentId}/fees`, key, input)),
    addDiscount: async (input, key) => ChargeAdjustment.parse(await write("POST", "/v1/discounts", key, input)),
    cancelDiscount: async (id, input, key) => ChargeAdjustment.parse(await write("POST", `/v1/discounts/${id}/cancel`, key, input)),
    applySuggestedDiscount: async (input, key) =>
      ChargeAdjustment.parse(await write("POST", "/v1/discount-suggestions/apply", key, input)),
    dismissSuggestedDiscount: async (input, key) => {
      await write("POST", "/v1/discount-suggestions/dismiss", key, input);
    },
    cancelCharge: async (id, input, key) => Charge.parse(await write("POST", `/v1/charges/${id}/cancel`, key, input)),
    saveSchedule: async (input, key) => PaymentSchedule.parse(await write("PUT", "/v1/schedules", key, input)),
    addOpeningBalance: async (input, key) => Charge.parse(await write("POST", "/v1/opening-balances", key, input)),
    changePayer: async (studentId, input, key) => {
      await write("POST", `/v1/students/${studentId}/payer-change`, key, input);
    },
    applyWithdrawalWaiver: async (enrollmentId, key) => {
      await write("POST", `/v1/enrollments/${enrollmentId}/withdrawal-waiver`, key);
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
    listPayments: async (p) => PaymentListResult.parse(await request("/v1/payments", { query: { ...p } })),
    getPaymentDraft: async (familyAccountId, academicYearId, branchId) =>
      PaymentDraft.parse(await request(`/v1/families/${familyAccountId}/payment-draft`, { query: { academicYearId, branchId } })),
    getReceipt: async (id) => ReceiptView.parse(await request(`/v1/payments/${id}/receipt`)),
    // The form's key travels in the body too; both must match (02-api §6).
    createPayment: async (input) => Payment.parse(await write("POST", "/v1/payments", input.idempotencyKey, input)),
    approvePayment: async (id, key) => Payment.parse(await write("POST", `/v1/payments/${id}/approve`, key)),
    cancelPayment: async (id, input, key) => Payment.parse(await write("POST", `/v1/payments/${id}/cancel`, key, input)),
    refundPayment: async (id, input, key) => PaymentRefund.parse(await write("POST", `/v1/payments/${id}/refunds`, key, input)),
    applyPriceList: async (input, key) =>
      z.object({ applied: z.number() }).parse(await write("POST", "/v1/price-list/apply", key, input)),
  };
};

/** The page behind a receipt's QR: no session, so no refresh either. */
export const httpPublicReceipts = (request: Requester): PublicReceiptsRepository => ({
  verify: async (token) =>
    ReceiptVerification.parse(await request(`/v1/public/receipts/${encodeURIComponent(token)}`, { noRefresh: true })),
});

const Settings = z.object({
  feeItems: z.array(FeeItem),
  presets: z.array(DiscountPreset),
  policy: FinancePolicy,
  templates: MessageTemplates,
  roles: z.array(z.object({ key: z.string(), name: z.string() })),
});

export const httpFinanceSettings = (request: Requester): FinanceSettingsRepository => {
  // Setting a value twice gives the same value: a key per call is enough here.
  const keyed = sender(request);
  const write = (method: "POST" | "PUT", path: string, body?: unknown) =>
    keyed(method, path, crypto.randomUUID(), body);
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
