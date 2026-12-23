/**
 * Finance settings (docs/server/02-api.md §7.7, `FinanceSettingsRepository`):
 * fee types, the price list per year/branch/grade (DEC-025), discount presets,
 * the finance policies (DEC-027) and the message texts. Owner only
 * (`finance_settings` on the whole school); the same rules and messages as the
 * mock's `mocks/ops/financeSettings.ts`. Each write is one transaction with
 * its audit row.
 */
import { sql, type Selectable } from "kysely";
import { conflict, forbidden, notFound, validation } from "@/shared/errors";
import { mergePatch } from "@/shared/patch";
import { can } from "@/shared/permissions";
import {
  CopyPriceListInput,
  CreateFeeItemInput,
  DEFAULT_MESSAGE_TEMPLATES,
  DiscountPresetInput,
  DiscountPresetPatch,
  FeeItemPatch,
  FinancePolicy,
  FinancePolicyPatch,
  MessageTemplates,
  MessageTemplatesPatch,
  SavePriceListInput,
  type DiscountPreset,
  type FeeItem,
  type Id,
  type PriceListEntry,
} from "@/shared/schemas";
import { inTransaction } from "../../db/transaction";
import type { DB } from "../../db/types";
import { requirePermission } from "../access";
import { writeAudit } from "../audit";
import { ts, type Ctx } from "../setup/common";
import { branchCurrencyOf, feeItemOf, financePolicyOf, presetOf, type Q } from "./common";

/** `FinanceSettings` of the web contracts. */
export type FinanceSettings = {
  feeItems: FeeItem[];
  presets: DiscountPreset[];
  policy: FinancePolicy;
  templates: MessageTemplates;
  /** Roles that can be chosen for discountGrantRoles. */
  roles: { key: string; name: string }[];
};

const must = <T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: unknown[] } } },
  raw: unknown,
  message: string,
): T => {
  return ok(schema.safeParse(raw), message);
};

/** The parsed value, or the message with what is wrong. */
const ok = <T>(r: { success: true; data: T } | { success: false; error: { issues: unknown[] } }, message: string): T => {
  if (!r.success) throw validation(message, r.error.issues as never);
  return r.data;
};

const requireWrite = (ctx: Ctx) => requirePermission(ctx.actor, "update", "finance_settings");

const audit = (ctx: Ctx, q: Q, action: string, entityType: string, entityId: Id, extra: { branchId?: Id; before?: unknown; after?: unknown } = {}) =>
  writeAudit(q, { actorId: ctx.actor.userId, action, entityType, entityId, requestId: ctx.requestId, ...extra });

const priceOf = (r: Selectable<DB["priceListEntries"]>): PriceListEntry => ({
  id: r.id,
  academicYearId: r.academicYearId,
  branchId: r.branchId,
  gradeId: r.gradeId,
  feeItemId: r.feeItemId,
  amountMinor: Number(r.amountMinor),
  currency: r.currency.trim(),
  createdAt: ts(r.createdAt),
  updatedAt: ts(r.updatedAt),
  createdBy: r.createdBy,
});

export async function priceListOf(q: Q, academicYearId: Id, branchId: Id): Promise<PriceListEntry[]> {
  const rows = await q
    .selectFrom("priceListEntries")
    .selectAll()
    .where("academicYearId", "=", academicYearId)
    .where("branchId", "=", branchId)
    .orderBy("createdAt")
    .orderBy("id")
    .execute();
  return rows.map(priceOf);
}

/** The stored texts; one a stored set lacks takes the original. */
const templatesOf = (stored: unknown): MessageTemplates =>
  MessageTemplates.parse({ ...DEFAULT_MESSAGE_TEMPLATES, ...((stored as object | null | undefined) ?? {}) });

export async function getSettings(ctx: Ctx): Promise<FinanceSettings> {
  // Anyone who sees fees may read them (the fees step needs presets and policy).
  if (!can(ctx.actor.grants, "view", "finance_settings") && !can(ctx.actor.grants, "view", "fees"))
    throw forbidden();
  const db = ctx.db;
  const school = await db.selectFrom("schoolSettings").select("messageTemplates").executeTakeFirst();
  return {
    feeItems: (await db.selectFrom("feeItems").selectAll().orderBy("createdAt").orderBy("id").execute()).map(feeItemOf),
    presets: (await db.selectFrom("discountPresets").selectAll().orderBy("createdAt").orderBy("id").execute()).map(presetOf),
    policy: await financePolicyOf(db),
    templates: templatesOf(school?.messageTemplates),
    roles: await db.selectFrom("roles").select(["key", "name"]).orderBy("createdAt").orderBy("id").execute(),
  };
}

export async function getPriceList(ctx: Ctx, academicYearId: Id, branchId: Id): Promise<PriceListEntry[]> {
  requirePermission(ctx.actor, "view", "finance_settings");
  return priceListOf(ctx.db, academicYearId, branchId);
}

export async function savePriceList(ctx: Ctx, raw: unknown): Promise<PriceListEntry[]> {
  requireWrite(ctx);
  const input = must(SavePriceListInput, raw, "راجع الأسعار المدخلة");
  return inTransaction(ctx.db, async (tx) => {
    const year = await tx.selectFrom("academicYears").select("archivedAt").where("id", "=", input.academicYearId).executeTakeFirst();
    if (!year) throw notFound("العام الدراسي");
    if (year.archivedAt) throw conflict("العام الدراسي مؤرشف");
    const branch = await tx.selectFrom("branches").select("id").where("id", "=", input.branchId).forUpdate().executeTakeFirst();
    if (!branch) throw notFound("الفرع");
    const currency = await branchCurrencyOf(tx, input.branchId);
    let changed = 0;
    for (const e of input.entries) {
      if (!(await tx.selectFrom("grades").select("id").where("id", "=", e.gradeId).executeTakeFirst())) throw notFound("الصف");
      if (!(await tx.selectFrom("feeItems").select("id").where("id", "=", e.feeItemId).executeTakeFirst())) throw notFound("نوع الرسوم");
      const cell = await tx
        .selectFrom("priceListEntries")
        .select(["id", "amountMinor"])
        .where("academicYearId", "=", input.academicYearId)
        .where("branchId", "=", input.branchId)
        .where("gradeId", "=", e.gradeId)
        .where("feeItemId", "=", e.feeItemId)
        .executeTakeFirst();
      if (e.amountMinor === null) {
        if (cell) {
          await tx.deleteFrom("priceListEntries").where("id", "=", cell.id).execute();
          changed += 1;
        }
        continue;
      }
      if (cell) {
        if (Number(cell.amountMinor) === e.amountMinor) continue;
        await tx.updateTable("priceListEntries").set({ amountMinor: e.amountMinor, currency, updatedAt: ctx.now }).where("id", "=", cell.id).execute();
      } else {
        await tx
          .insertInto("priceListEntries")
          .values({
            academicYearId: input.academicYearId,
            branchId: input.branchId,
            gradeId: e.gradeId,
            feeItemId: e.feeItemId,
            amountMinor: e.amountMinor,
            currency,
            createdBy: ctx.actor.userId,
            createdAt: ctx.now,
            updatedAt: ctx.now,
          })
          .execute();
      }
      changed += 1;
    }
    if (changed > 0)
      await audit(ctx, tx, "price_list.save", "price_list", input.branchId, {
        branchId: input.branchId,
        after: { academicYearId: input.academicYearId, changed },
      });
    return priceListOf(tx, input.academicYearId, input.branchId);
  });
}

/** Copies a previous year's prices into cells that are still empty. */
export async function copyPriceList(ctx: Ctx, raw: unknown): Promise<{ copied: number }> {
  requireWrite(ctx);
  const { fromYearId, toYearId, branchId } = must(CopyPriceListInput, raw, "بيانات النسخ غير صالحة");
  if (fromYearId === toYearId) throw validation("اختر عاماً مختلفاً للنسخ منه");
  return inTransaction(ctx.db, async (tx) => {
    const target = await tx.selectFrom("academicYears").select("archivedAt").where("id", "=", toYearId).executeTakeFirst();
    if (!target || target.archivedAt) throw conflict("العام الدراسي مؤرشف");
    const branch = await tx.selectFrom("branches").select("id").where("id", "=", branchId).forUpdate().executeTakeFirst();
    if (!branch) throw notFound("الفرع");
    const currency = await branchCurrencyOf(tx, branchId);
    const made = await sql<{ id: Id }>`
      insert into price_list_entries (academic_year_id, branch_id, grade_id, fee_item_id, amount_minor, currency, created_by, created_at, updated_at)
      select ${toYearId}, branch_id, grade_id, fee_item_id, amount_minor, currency, ${ctx.actor.userId}, ${ctx.now}, ${ctx.now}
      from price_list_entries
      where academic_year_id = ${fromYearId} and branch_id = ${branchId} and currency = ${currency}
      on conflict on constraint price_list_key do nothing
      returning id`.execute(tx);
    const copied = made.rows.length;
    if (copied === 0) throw validation("لا أسعار جديدة للنسخ من العام المختار");
    await audit(ctx, tx, "price_list.copy", "price_list", branchId, { branchId, after: { fromYearId, toYearId, copied } });
    return { copied };
  });
}

export async function saveFeeItem(ctx: Ctx, id: Id | null, raw: unknown): Promise<FeeItem> {
  requireWrite(ctx);
  return inTransaction(ctx.db, async (tx) => {
    // Two names cannot slip past each other: the check and the write are serialized.
    await sql`select pg_advisory_xact_lock(hashtext('tabshora:fee-items'))`.execute(tx);
    const before = id ? await tx.selectFrom("feeItems").selectAll().where("id", "=", id).executeTakeFirst() : undefined;
    if (id && !before) throw notFound("نوع الرسوم");
    const current = before && { name: before.name, kind: before.kind };
    const data = ok(mergePatch(CreateFeeItemInput, FeeItemPatch, current, raw), "راجع بيانات نوع الرسوم");
    const name = data.name.trim();
    const same = await sql<{ e: boolean }>`
      select exists(select 1 from fee_items where archived_at is null and btrim(name) = ${name}
        and id is distinct from ${id}::uuid) as e`.execute(tx);
    if (same.rows[0]?.e) throw conflict("يوجد نوع رسوم بالاسم نفسه");
    if (id && before) {
      const row = await tx.updateTable("feeItems").set({ name, kind: data.kind, updatedAt: ctx.now }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      await audit(ctx, tx, "fee_item.update", "fee_item", id, { before: feeItemOf(before), after: feeItemOf(row) });
      return feeItemOf(row);
    }
    const row = await tx
      .insertInto("feeItems")
      .values({ name, kind: data.kind, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now })
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(ctx, tx, "fee_item.create", "fee_item", row.id, { after: feeItemOf(row) });
    return feeItemOf(row);
  });
}

export async function archiveFeeItem(ctx: Ctx, id: Id): Promise<FeeItem> {
  requireWrite(ctx);
  return inTransaction(ctx.db, async (tx) => {
    const before = await tx.selectFrom("feeItems").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
    if (!before) throw notFound("نوع الرسوم");
    if (before.archivedAt) return feeItemOf(before);
    const row = await tx.updateTable("feeItems").set({ archivedAt: ctx.now, updatedAt: ctx.now }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
    await audit(ctx, tx, "fee_item.archive", "fee_item", id, { after: feeItemOf(row) });
    return feeItemOf(row);
  });
}

export async function saveDiscountPreset(ctx: Ctx, id: Id | null, raw: unknown): Promise<DiscountPreset> {
  requireWrite(ctx);
  return inTransaction(ctx.db, async (tx) => {
    const before = id ? await tx.selectFrom("discountPresets").selectAll().where("id", "=", id).forUpdate().executeTakeFirst() : undefined;
    if (id && !before) throw notFound("الخصم الجاهز");
    const now = before && presetOf(before);
    const current = now && {
      name: now.name,
      kind: now.kind,
      type: now.type,
      value: now.value,
      currency: now.currency,
      siblingOrderAtLeast: now.siblingOrderAtLeast,
    };
    const input = ok(mergePatch(DiscountPresetInput, DiscountPresetPatch, current, raw), "بيانات الخصم غير صالحة");
    if (input.type === "amount" && input.currency === null) throw validation("حدّد عملة الخصم بالمبلغ");
    const data = { ...input, currency: input.type === "percent" ? null : input.currency };
    if (id && before) {
      const row = await tx.updateTable("discountPresets").set({ ...data, updatedAt: ctx.now }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      await audit(ctx, tx, "discount_preset.update", "discount_preset", id, { before: presetOf(before), after: presetOf(row) });
      return presetOf(row);
    }
    const row = await tx
      .insertInto("discountPresets")
      .values({ ...data, createdBy: ctx.actor.userId, createdAt: ctx.now, updatedAt: ctx.now })
      .returningAll()
      .executeTakeFirstOrThrow();
    await audit(ctx, tx, "discount_preset.create", "discount_preset", row.id, { after: presetOf(row) });
    return presetOf(row);
  });
}

export async function archiveDiscountPreset(ctx: Ctx, id: Id): Promise<DiscountPreset> {
  requireWrite(ctx);
  return inTransaction(ctx.db, async (tx) => {
    const before = await tx.selectFrom("discountPresets").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
    if (!before) throw notFound("الخصم الجاهز");
    if (before.archivedAt) return presetOf(before);
    const row = await tx.updateTable("discountPresets").set({ archivedAt: ctx.now, updatedAt: ctx.now }).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
    await audit(ctx, tx, "discount_preset.archive", "discount_preset", id, { after: presetOf(row) });
    return presetOf(row);
  });
}

/** The changed policies over the stored ones, read under the row's lock; the Bankak rate is a payment's to write. */
export async function updatePolicy(ctx: Ctx, raw: unknown): Promise<FinancePolicy> {
  requireWrite(ctx);
  const patch = must(FinancePolicyPatch, raw, "السياسات غير صالحة");
  return inTransaction(ctx.db, async (tx) => {
    const keys = new Set((await tx.selectFrom("roles").select("key").execute()).map((r) => r.key));
    if (patch.discountGrantRoles?.some((k) => !keys.has(k))) throw validation("دور غير معروف في صلاحية منح الخصومات");
    const school = await tx.selectFrom("schoolSettings").select("id").forUpdate().executeTakeFirstOrThrow();
    const before = await financePolicyOf(tx);
    if (Object.keys(patch).length === 0) return before;
    const policy = FinancePolicy.parse({ ...before, ...patch });
    await tx.updateTable("schoolSettings").set({ financePolicy: JSON.stringify(policy), updatedAt: ctx.now }).where("id", "=", school.id).execute();
    await audit(ctx, tx, "finance.policy", "school", school.id, { before, after: policy });
    return policy;
  });
}

export async function updateMessageTemplates(ctx: Ctx, raw: unknown): Promise<MessageTemplates> {
  requireWrite(ctx);
  const patch = must(MessageTemplatesPatch, raw, "راجع نص الرسائل");
  return inTransaction(ctx.db, async (tx) => {
    const school = await tx.selectFrom("schoolSettings").select(["id", "messageTemplates"]).forUpdate().executeTakeFirstOrThrow();
    const before = templatesOf(school.messageTemplates);
    if (Object.keys(patch).length === 0) return before;
    const templates = MessageTemplates.parse({ ...before, ...patch });
    await tx.updateTable("schoolSettings").set({ messageTemplates: JSON.stringify(templates), updatedAt: ctx.now }).where("id", "=", school.id).execute();
    await audit(ctx, tx, "finance.templates", "school", school.id, { before, after: templates });
    return templates;
  });
}
