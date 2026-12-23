/**
 * Finance settings (owner, resource finance_settings): fee items, the price
 * list per branch/year/grade (DEC-025), discount presets and the finance
 * policies (DEC-027). Plus the bulk "apply the price list to students with
 * no fees".
 */
import {
  ApplyPriceListInput,
  CopyPriceListInput,
  CreateFeeItemInput,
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
  type PriceListApplyRow,
  type PriceListEntry,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import { mergePatch } from "@/shared/patch";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import { branchCurrency } from "./queries";
import { payerGuardianId, setStudentFees } from "./family";

/* ---------- fee items ---------- */

export function saveFeeItem(
  ctx: OpContext,
  id: Id | null,
  raw: FeeItemPatch,
): FeeItem {
  const { db } = ctx;
  const current = id ? db.feeItems.find((f) => f.id === id) : undefined;
  if (id && !current) throw notFound("نوع الرسوم");
  const parsed = mergePatch(
    CreateFeeItemInput,
    FeeItemPatch,
    current && { name: current.name, kind: current.kind },
    raw,
  );
  if (!parsed.success)
    throw validation("راجع بيانات نوع الرسوم", parsed.error.issues);
  const name = parsed.data.name.trim();
  if (
    db.feeItems.some(
      (f) => f.id !== id && f.archivedAt === null && f.name.trim() === name,
    )
  )
    throw conflict("يوجد نوع رسوم بالاسم نفسه");
  if (current) {
    const row = current;
    const before = { ...row };
    row.name = name;
    row.kind = parsed.data.kind;
    row.updatedAt = ctx.now;
    writeAudit(ctx, {
      action: "fee_item.update",
      entityType: "fee_item",
      entityId: row.id,
      branchId: null,
      before,
      after: row,
    });
    return row;
  }
  const row: FeeItem = {
    id: ctx.newId(),
    name,
    kind: parsed.data.kind,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
    archivedAt: null,
  };
  db.feeItems.push(row);
  writeAudit(ctx, {
    action: "fee_item.create",
    entityType: "fee_item",
    entityId: row.id,
    branchId: null,
    after: row,
  });
  return row;
}

export function archiveFeeItem(ctx: OpContext, id: Id): FeeItem {
  const row = ctx.db.feeItems.find((f) => f.id === id);
  if (!row) throw notFound("نوع الرسوم");
  if (row.archivedAt) return row;
  row.archivedAt = ctx.now;
  row.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "fee_item.archive",
    entityType: "fee_item",
    entityId: row.id,
    branchId: null,
    after: row,
  });
  return row;
}

/* ---------- price list ---------- */

export const priceListOf = (db: MockDb, academicYearId: Id, branchId: Id) =>
  db.priceListEntries.filter(
    (e) => e.academicYearId === academicYearId && e.branchId === branchId,
  );

/** Upsert the given cells; a null amount removes the price. */
export function savePriceList(
  ctx: OpContext,
  raw: SavePriceListInput,
): PriceListEntry[] {
  const parsed = SavePriceListInput.safeParse(raw);
  if (!parsed.success)
    throw validation("راجع الأسعار المدخلة", parsed.error.issues);
  const input = parsed.data;
  const { db } = ctx;
  const year = db.academicYears.find((y) => y.id === input.academicYearId);
  if (!year) throw notFound("العام الدراسي");
  if (year.archivedAt) throw conflict("العام الدراسي مؤرشف");
  if (!db.branches.some((b) => b.id === input.branchId))
    throw notFound("الفرع");
  const currency = branchCurrency(db, input.branchId);
  let changed = 0;
  for (const e of input.entries) {
    if (!db.grades.some((g) => g.id === e.gradeId)) throw notFound("الصف");
    if (!db.feeItems.some((f) => f.id === e.feeItemId))
      throw notFound("نوع الرسوم");
    const idx = db.priceListEntries.findIndex(
      (x) =>
        x.academicYearId === input.academicYearId &&
        x.branchId === input.branchId &&
        x.gradeId === e.gradeId &&
        x.feeItemId === e.feeItemId,
    );
    const existing = idx >= 0 ? db.priceListEntries[idx] : undefined;
    if (e.amountMinor === null) {
      if (idx >= 0) {
        db.priceListEntries.splice(idx, 1);
        changed += 1;
      }
      continue;
    }
    if (existing) {
      if (existing.amountMinor === e.amountMinor) continue;
      existing.amountMinor = e.amountMinor;
      existing.currency = currency;
      existing.updatedAt = ctx.now;
    } else {
      db.priceListEntries.push({
        id: ctx.newId(),
        academicYearId: input.academicYearId,
        branchId: input.branchId,
        gradeId: e.gradeId,
        feeItemId: e.feeItemId,
        amountMinor: e.amountMinor,
        currency,
        createdAt: ctx.now,
        updatedAt: ctx.now,
        createdBy: ctx.actorId,
      });
    }
    changed += 1;
  }
  if (changed > 0)
    writeAudit(ctx, {
      action: "price_list.save",
      entityType: "price_list",
      entityId: input.branchId,
      branchId: input.branchId,
      after: { academicYearId: input.academicYearId, changed },
    });
  return priceListOf(db, input.academicYearId, input.branchId);
}

/** Copies a previous year's prices into cells that are still empty. */
export function copyPriceList(
  ctx: OpContext,
  raw: CopyPriceListInput,
): { copied: number } {
  const parsed = CopyPriceListInput.safeParse(raw);
  if (!parsed.success) throw validation("بيانات النسخ غير صالحة");
  const { fromYearId, toYearId, branchId } = parsed.data;
  if (fromYearId === toYearId) throw validation("اختر عاماً مختلفاً للنسخ منه");
  const { db } = ctx;
  const target = db.academicYears.find((y) => y.id === toYearId);
  if (!target || target.archivedAt) throw conflict("العام الدراسي مؤرشف");
  const currency = branchCurrency(db, branchId);
  const existing = priceListOf(db, toYearId, branchId);
  let copied = 0;
  for (const e of priceListOf(db, fromYearId, branchId)) {
    if (e.currency !== currency) continue;
    if (
      existing.some(
        (x) => x.gradeId === e.gradeId && x.feeItemId === e.feeItemId,
      )
    )
      continue;
    db.priceListEntries.push({
      ...e,
      id: ctx.newId(),
      academicYearId: toYearId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      createdBy: ctx.actorId,
    });
    copied += 1;
  }
  if (copied === 0) throw validation("لا أسعار جديدة للنسخ من العام المختار");
  writeAudit(ctx, {
    action: "price_list.copy",
    entityType: "price_list",
    entityId: branchId,
    branchId,
    after: { fromYearId, toYearId, copied },
  });
  return { copied };
}

/* ---------- bulk apply ---------- */

/**
 * Active students of the year (in `branchIds` when given) with no fee
 * charge in that year, and what the price list of their grade would add.
 */
export function priceListApplyRows(
  db: MockDb,
  academicYearId: Id,
  branchIds: ReadonlySet<Id> | null,
): PriceListApplyRow[] {
  const charged = new Set(
    db.charges
      .filter(
        (c) =>
          c.academicYearId === academicYearId &&
          c.kind === "fee" &&
          c.lifecycle === "active" &&
          c.studentId !== null,
      )
      .map((c) => c.studentId),
  );
  const rows: PriceListApplyRow[] = [];
  for (const e of db.enrollments) {
    if (e.academicYearId !== academicYearId || e.status !== "active") continue;
    if (branchIds && !branchIds.has(e.branchId)) continue;
    if (charged.has(e.studentId)) continue;
    const student = db.students.find((s) => s.id === e.studentId);
    const section = db.sections.find((s) => s.id === e.sectionId);
    const grade = db.grades.find((g) => g.id === section?.gradeId);
    const branch = db.branches.find((b) => b.id === e.branchId);
    if (!student || !section || !grade || !branch) continue;
    const payer = payerGuardianId(db, student.id);
    const guardian = db.guardians.find((g) => g.id === payer);
    const currency = branchCurrency(db, branch.id);
    const items = priceListOf(db, academicYearId, branch.id)
      .filter(
        (p) =>
          p.gradeId === grade.id &&
          p.currency === currency &&
          db.feeItems.some(
            (f) => f.id === p.feeItemId && f.archivedAt === null,
          ),
      )
      .map((p) => ({
        feeItemId: p.feeItemId,
        name: db.feeItems.find((f) => f.id === p.feeItemId)?.name ?? "",
        amountMinor: p.amountMinor,
      }));
    rows.push({
      studentId: student.id,
      studentNumber: student.studentNumber,
      fullName: student.fullName,
      gradeName: grade.name,
      sectionName: section.name,
      branchName: branch.name,
      guardianName: guardian?.fullName ?? null,
      currency,
      items,
      totalMinor: items.reduce((s, i) => s + i.amountMinor, 0),
      blockedReason: !payer
        ? "لا يوجد ولي أمر دافع"
        : items.length === 0
          ? "لا أسعار لهذا الصف في أسعار الصفوف"
          : null,
    });
  }
  return rows.sort((a, b) => a.studentNumber.localeCompare(b.studentNumber));
}

/** Charges from the price list for the chosen students; default schedules. */
export function applyPriceList(
  ctx: OpContext,
  raw: ApplyPriceListInput,
  branchIds: ReadonlySet<Id> | null,
): { applied: number } {
  const parsed = ApplyPriceListInput.safeParse(raw);
  if (!parsed.success)
    throw validation("اختر الطلاب أولاً", parsed.error.issues);
  const { academicYearId, studentIds } = parsed.data;
  const { db } = ctx;
  const rows = priceListApplyRows(db, academicYearId, branchIds);
  for (const id of new Set(studentIds)) {
    const row = rows.find((r) => r.studentId === id);
    if (!row) throw conflict("طالب لديه رسوم مسبقاً أو خارج نطاقك");
    if (row.blockedReason)
      throw validation(`${row.fullName}: ${row.blockedReason}`);
    const enrollment = db.enrollments.find(
      (e) =>
        e.studentId === id &&
        e.academicYearId === academicYearId &&
        e.status === "active",
    );
    if (!enrollment) throw notFound("تسجيل الطالب");
    setStudentFees(
      ctx,
      {
        studentId: id,
        enrollmentId: enrollment.id,
        items: row.items.map((i) => ({
          feeItemId: i.feeItemId,
          amountMinor: i.amountMinor,
        })),
        discounts: [],
        schedule: "default",
        scheduleLines: null,
      },
      { audit: false },
    );
  }
  const applied = new Set(studentIds).size;
  writeAudit(ctx, {
    action: "price_list.apply",
    entityType: "price_list",
    entityId: academicYearId,
    branchId: null,
    after: { academicYearId, applied, studentIds: [...new Set(studentIds)] },
  });
  return { applied };
}

/* ---------- discount presets ---------- */

export function saveDiscountPreset(
  ctx: OpContext,
  id: Id | null,
  raw: DiscountPresetPatch,
): DiscountPreset {
  const { db } = ctx;
  const current = id ? db.discountPresets.find((p) => p.id === id) : undefined;
  if (id && !current) throw notFound("الخصم الجاهز");
  const parsed = mergePatch(
    DiscountPresetInput,
    DiscountPresetPatch,
    current && {
      name: current.name,
      kind: current.kind,
      type: current.type,
      value: current.value,
      currency: current.currency,
      siblingOrderAtLeast: current.siblingOrderAtLeast,
    },
    raw,
  );
  if (!parsed.success)
    throw validation("بيانات الخصم غير صالحة", parsed.error.issues);
  const input = parsed.data;
  if (input.type === "amount" && input.currency === null)
    throw validation("حدّد عملة الخصم بالمبلغ");
  const data = {
    ...input,
    currency: input.type === "percent" ? null : input.currency,
  };
  if (current) {
    const row = current;
    const before = { ...row };
    Object.assign(row, data, { updatedAt: ctx.now });
    writeAudit(ctx, {
      action: "discount_preset.update",
      entityType: "discount_preset",
      entityId: row.id,
      branchId: null,
      before,
      after: row,
    });
    return row;
  }
  const row: DiscountPreset = {
    ...data,
    id: ctx.newId(),
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
    archivedAt: null,
  };
  db.discountPresets.push(row);
  writeAudit(ctx, {
    action: "discount_preset.create",
    entityType: "discount_preset",
    entityId: row.id,
    branchId: null,
    after: row,
  });
  return row;
}

export function archiveDiscountPreset(ctx: OpContext, id: Id): DiscountPreset {
  const row = ctx.db.discountPresets.find((p) => p.id === id);
  if (!row) throw notFound("الخصم الجاهز");
  if (row.archivedAt) return row;
  row.archivedAt = ctx.now;
  row.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "discount_preset.archive",
    entityType: "discount_preset",
    entityId: row.id,
    branchId: null,
    after: row,
  });
  return row;
}

/* ---------- policies ---------- */

export function updateFinancePolicy(
  ctx: OpContext,
  raw: FinancePolicyPatch,
): FinancePolicy {
  const parsed = FinancePolicyPatch.safeParse(raw);
  if (!parsed.success)
    throw validation("السياسات غير صالحة", parsed.error.issues);
  const { db } = ctx;
  const keys = new Set(db.roles.map((r) => r.key));
  if (parsed.data.discountGrantRoles?.some((k) => !keys.has(k)))
    throw validation("دور غير معروف في صلاحية منح الخصومات");
  const before = structuredClone(db.school.financePolicy);
  if (Object.keys(parsed.data).length === 0) return before;
  const after = FinancePolicy.parse({ ...before, ...parsed.data });
  db.school.financePolicy = after;
  db.school.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "finance.policy",
    entityType: "school",
    entityId: db.school.id,
    branchId: null,
    before,
    after,
  });
  return after;
}

/** The WhatsApp texts (receipt, reminder): owner, with an audit entry. */
export function updateMessageTemplates(
  ctx: OpContext,
  raw: MessageTemplatesPatch,
): MessageTemplates {
  const parsed = MessageTemplatesPatch.safeParse(raw);
  if (!parsed.success)
    throw validation("راجع نص الرسائل", parsed.error.issues);
  const { db } = ctx;
  const before = structuredClone(db.school.messageTemplates);
  if (Object.keys(parsed.data).length === 0) return before;
  const after = MessageTemplates.parse({ ...before, ...parsed.data });
  db.school.messageTemplates = after;
  db.school.updatedAt = ctx.now;
  writeAudit(ctx, {
    action: "finance.templates",
    entityType: "school",
    entityId: db.school.id,
    branchId: null,
    before,
    after,
  });
  return after;
}
