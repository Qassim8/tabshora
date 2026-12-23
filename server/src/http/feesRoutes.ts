/**
 * The finance routes (docs/server/02-api.md §7.7, without payments: B3). All
 * of them need the fees module; a route only reads the request and calls the
 * service, which checks the permission and the scope itself. Writes carry
 * `Idempotency-Key` (§6).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AppError } from "@/shared/errors";
import { FamilyFilter, Id, IsoDate } from "@/shared/schemas";
import type { Db } from "../db";
import { requireModule } from "../services/access";
import { PreviewFamilyFeesInput, previewFamilyFees } from "../services/fees/preview";
import { applyPriceList, previewPriceListApply } from "../services/fees/priceList";
import * as read from "../services/fees/read";
import * as settings from "../services/fees/settings";
import * as write from "../services/fees/write";
import { idempotencyKeyOf } from "../services/idempotency";
import type { Ctx } from "../services/setup/common";

const IdParam = z.object({ id: Id });
const YearQuery = z.object({ academicYearId: Id });
const Branch = Id.nullable().optional().transform((v) => v ?? null);
const ListScope = { academicYearId: Id, branchId: Branch, search: z.string().optional() };
const FamiliesQuery = z.object({
  ...ListScope,
  filter: FamilyFilter.optional(),
  sortBy: z.enum(["guardianName", "remaining", "overdue"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
});
const CountsQuery = z.object(ListScope);
const MonthQuery = z.object({ academicYearId: Id, branchId: Branch });
const RegistrationQuery = z.object({
  sectionId: Id,
  payerGuardianId: Id.optional(),
  birthDate: IsoDate.optional(),
  academicYearId: Id,
});
const PriceQuery = z.object({ academicYearId: Id, branchId: Id });

export function registerFeesRoutes(app: FastifyInstance, db: Db, clock: () => Date): void {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const ctxOf = (req: FastifyRequest): Ctx => {
    if (!req.actor) throw new AppError("unauthenticated", "انتهت الجلسة؛ سجّل الدخول من جديد");
    requireModule(app.modules, "fees");
    return { db, actor: req.actor, modules: app.modules, now: clock(), requestId: String(req.id) };
  };
  const keyOf = (req: FastifyRequest) => idempotencyKeyOf(req.headers["idempotency-key"]);

  /* ---------- reads ---------- */

  // A read, sent as POST because the children travel in the body.
  api.post("/api/v1/registration-fees/family-preview", { schema: { body: PreviewFamilyFeesInput } }, async (req) =>
    previewFamilyFees(ctxOf(req), req.body),
  );
  api.get("/api/v1/registration-fees/preview", { schema: { querystring: RegistrationQuery } }, async (req) =>
    read.previewRegistrationFees(ctxOf(req), {
      ...req.query,
      payerGuardianId: req.query.payerGuardianId ?? null,
      birthDate: req.query.birthDate ?? null,
    }),
  );
  api.get("/api/v1/students/:id/account", { schema: { params: IdParam, querystring: YearQuery } }, async (req) =>
    read.getStudentAccount(ctxOf(req), req.params.id, req.query.academicYearId),
  );
  api.get("/api/v1/students/:id/fees-draft", { schema: { params: IdParam, querystring: YearQuery } }, async (req) =>
    read.getStudentFeesDraft(ctxOf(req), req.params.id, req.query.academicYearId),
  );
  api.get("/api/v1/families", { config: { branchScoped: true }, schema: { querystring: FamiliesQuery } }, async (req) =>
    read.listFamilies(ctxOf(req), req.query),
  );
  api.get("/api/v1/families/counts", { config: { branchScoped: true }, schema: { querystring: CountsQuery } }, async (req) =>
    read.countFamilies(ctxOf(req), req.query),
  );
  api.get("/api/v1/month-collection", { config: { branchScoped: true }, schema: { querystring: MonthQuery } }, async (req) =>
    read.monthCollection(ctxOf(req), req.query),
  );
  api.get("/api/v1/families/:id", { schema: { params: IdParam, querystring: YearQuery } }, async (req) =>
    read.getFamily(ctxOf(req), req.params.id, req.query.academicYearId),
  );
  api.get("/api/v1/guardians/:id/families", { schema: { params: IdParam } }, async (req) =>
    read.familyOfGuardianLinks(ctxOf(req), req.params.id),
  );
  api.get("/api/v1/discount-presets", async (req) => read.listDiscountPresets(ctxOf(req)));
  api.get(
    "/api/v1/price-list/apply-preview",
    { config: { branchScoped: true }, schema: { querystring: MonthQuery } },
    async (req) => previewPriceListApply(ctxOf(req), req.query),
  );

  /* ---------- writes ---------- */

  api.post("/api/v1/families/:id/reminders", { schema: { params: IdParam } }, async (req, reply) =>
    reply.code(201).send(await read.recordReminder(ctxOf(req), keyOf(req), req.params.id)),
  );
  api.put("/api/v1/students/:id/fees", { schema: { params: IdParam } }, async (req) =>
    write.saveStudentFees(ctxOf(req), keyOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/discounts", async (req, reply) =>
    reply.code(201).send(await write.addDiscount(ctxOf(req), keyOf(req), req.body)),
  );
  api.post("/api/v1/discounts/:id/cancel", { schema: { params: IdParam } }, async (req) =>
    write.cancelDiscount(ctxOf(req), keyOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/discount-suggestions/apply", async (req, reply) =>
    reply.code(201).send(await write.applySuggestedDiscount(ctxOf(req), keyOf(req), req.body)),
  );
  api.post("/api/v1/discount-suggestions/dismiss", async (req, reply) => {
    await write.dismissSuggestedDiscount(ctxOf(req), keyOf(req), req.body);
    return reply.code(204).send();
  });
  api.post("/api/v1/charges/:id/cancel", { schema: { params: IdParam } }, async (req) =>
    write.cancelCharge(ctxOf(req), keyOf(req), req.params.id, req.body),
  );
  api.put("/api/v1/schedules", async (req) => write.savePaymentDates(ctxOf(req), keyOf(req), req.body));
  api.post("/api/v1/opening-balances", async (req, reply) =>
    reply.code(201).send(await write.addOpeningBalance(ctxOf(req), keyOf(req), req.body)),
  );
  api.post("/api/v1/students/:id/payer-change", { schema: { params: IdParam } }, async (req, reply) => {
    await write.changePayer(ctxOf(req), keyOf(req), req.params.id, req.body);
    return reply.code(204).send();
  });
  api.post("/api/v1/enrollments/:id/withdrawal-waiver", { schema: { params: IdParam } }, async (req, reply) => {
    await write.waiveWithdrawn(ctxOf(req), keyOf(req), req.params.id);
    return reply.code(204).send();
  });
  api.post("/api/v1/price-list/apply", async (req) => applyPriceList(ctxOf(req), keyOf(req), req.body));

  /* ---------- finance settings ---------- */

  api.get("/api/v1/finance-settings", async (req) => settings.getSettings(ctxOf(req)));
  api.get("/api/v1/price-list", { config: { branchScoped: true }, schema: { querystring: PriceQuery } }, async (req) =>
    settings.getPriceList(ctxOf(req), req.query.academicYearId, req.query.branchId),
  );
  api.put("/api/v1/price-list", async (req) => settings.savePriceList(ctxOf(req), req.body));
  api.post("/api/v1/price-list/copy", async (req) => settings.copyPriceList(ctxOf(req), req.body));
  api.post("/api/v1/fee-items", async (req, reply) =>
    reply.code(201).send(await settings.saveFeeItem(ctxOf(req), null, req.body)),
  );
  api.put("/api/v1/fee-items/:id", { schema: { params: IdParam } }, async (req) =>
    settings.saveFeeItem(ctxOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/fee-items/:id/archive", { schema: { params: IdParam } }, async (req) =>
    settings.archiveFeeItem(ctxOf(req), req.params.id),
  );
  api.post("/api/v1/discount-presets", async (req, reply) =>
    reply.code(201).send(await settings.saveDiscountPreset(ctxOf(req), null, req.body)),
  );
  api.put("/api/v1/discount-presets/:id", { schema: { params: IdParam } }, async (req) =>
    settings.saveDiscountPreset(ctxOf(req), req.params.id, req.body),
  );
  api.post("/api/v1/discount-presets/:id/archive", { schema: { params: IdParam } }, async (req) =>
    settings.archiveDiscountPreset(ctxOf(req), req.params.id),
  );
  api.put("/api/v1/finance-policy", async (req) => settings.updatePolicy(ctxOf(req), req.body));
  api.put("/api/v1/message-templates", async (req) => settings.updateMessageTemplates(ctxOf(req), req.body));
}
