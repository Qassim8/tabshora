/**
 * The fees step of a family being registered (DEC-042): per child the grade's
 * prices and the sibling order over the guardian's earlier children and the
 * new ones; read only, nothing is written. `POST /registration-fees/family-preview`.
 */
import { sql } from "kysely";
import { notFound, validation } from "@/shared/errors";
import { can } from "@/shared/permissions";
import { FamilyFeesParams, Id as IdSchema, type FamilyFeesDraft, type SiblingOrderBy } from "@/shared/schemas";
import {
  liveAdjustments,
  siblingDiscountAlerts,
  siblingOrder,
  suggestDiscounts,
  yearNetPaid as yearNetPaidOf,
  type SiblingRank,
} from "@/shared/finance";
import { requirePermission } from "../access";
import { parse, type Ctx } from "../setup/common";
import { todayFor } from "../students/common";
import { scheduleStartOf } from "./family";
import {
  branchCurrencyOf,
  familyLedger,
  familyOfGuardian,
  financePolicyOf,
  presetOf,
  scheduleOf,
  siblingRanksOf,
  mayGrantDiscount,
} from "./common";

export const PreviewFamilyFeesInput = FamilyFeesParams.extend({ academicYearId: IdSchema });

const VIRTUAL = (i: number) => `new-child-${i}`;

export async function previewFamilyFees(ctx: Ctx, raw: unknown): Promise<FamilyFeesDraft> {
  const params = parse(PreviewFamilyFeesInput, raw);
  const db = ctx.db;
  const sectionIds = [...new Set(params.children.map((c) => c.sectionId))];
  const secs = sectionIds.length
    ? (await sql<{ id: string; branchId: string; academicYearId: string; gradeId: string }>`
        select id, branch_id as "branchId", academic_year_id as "academicYearId", grade_id as "gradeId"
        from sections where id = any(${sectionIds}::uuid[])`.execute(db)).rows
    : [];
  const byId = new Map(secs.map((s) => [s.id, s]));
  const used = params.children.map((c) => byId.get(c.sectionId));
  const first = used[0];
  if (!first || used.some((s) => s?.academicYearId !== params.academicYearId)) throw notFound("الشعبة");
  if (used.some((s) => s?.branchId !== first.branchId)) throw validation("سجّل الأبناء في فرع واحد وعام واحد في المرة الواحدة");
  requirePermission(ctx.actor, "view", "fees", { branchId: first.branchId });

  const branchId = first.branchId;
  const academicYearId = params.academicYearId;
  const currency = await branchCurrencyOf(db, branchId);
  const policy = await financePolicyOf(db);
  const orderBy: SiblingOrderBy = policy.siblingOrderBy;
  const today = await todayFor(db, ctx.now, branchId);
  const family = params.guardianId ? await familyOfGuardian(db, params.guardianId) : undefined;
  const guardian = params.guardianId
    ? await db.selectFrom("guardians").select("fullName").where("id", "=", params.guardianId).executeTakeFirst()
    : undefined;

  // The guardian's earlier children, then the new ones (registered after every enrolled child).
  const earlier = params.guardianId && family ? await siblingRanksOf(db, params.guardianId, academicYearId) : [];
  const fresh: SiblingRank[] = params.children.map((c, i) => ({
    studentId: VIRTUAL(i),
    studentNumber: `\uffff${String(i).padStart(4, "0")}`,
    birthDate: c.birthDate ?? "9999-12-31",
    firstEnrolledOn: "9999-12-31",
  }));
  const all = [...earlier, ...fresh];

  const feeItems = await db.selectFrom("feeItems").selectAll().where("archivedAt", "is", null).orderBy("createdAt").orderBy("id").execute();
  const prices = await db
    .selectFrom("priceListEntries")
    .selectAll()
    .where("academicYearId", "=", academicYearId)
    .where("branchId", "=", branchId)
    .where("currency", "=", currency)
    .execute();
  const allPresets = (await db.selectFrom("discountPresets").selectAll().orderBy("createdAt").orderBy("id").execute()).map(presetOf);

  const children = params.children.map((c, i) => {
    const gradeId = byId.get(c.sectionId)?.gradeId;
    const forGrade = prices.filter((x) => x.gradeId === gradeId);
    return {
      sectionId: c.sectionId,
      items: feeItems.map((f) => ({
        feeItemId: f.id,
        name: f.name,
        kind: f.kind,
        priceMinor: (() => {
          const p = forGrade.find((x) => x.feeItemId === f.id);
          return p ? Number(p.amountMinor) : null;
        })(),
      })),
      siblingOrder: siblingOrder(all, VIRTUAL(i), orderBy),
      suggestedPresetIds: suggestDiscounts({ children: all }, { studentId: VIRTUAL(i), currency }, allPresets, orderBy),
    };
  });

  // Earlier children who now qualify for a preset they lack (a new eldest child can move them
  // down the age order): shown, never applied here.
  const ledger = family ? await familyLedger(db, family.id) : null;
  const earlierWithFees = all.map((r) => {
    const charges = ledger
      ? ledger.charges.filter((c) => c.studentId === r.studentId && c.academicYearId === academicYearId && c.kind === "fee" && c.lifecycle === "active")
      : [];
    return {
      ...r,
      currency: charges[0]?.currency ?? null,
      appliedPresetIds: liveAdjustments(ledger?.adjustments ?? [])
        .filter((a) => a.presetId !== null && charges.some((c) => c.id === a.chargeId))
        .map((a) => a.presetId ?? ""),
    };
  });
  const earlierIds = new Set(earlier.map((e) => e.studentId));
  const dismissals = earlier.length
    ? await db
        .selectFrom("discountSuggestionDismissals")
        .select(["studentId", "presetId"])
        .where("studentId", "in", earlier.map((e) => e.studentId))
        .where("academicYearId", "=", academicYearId)
        .execute()
    : [];
  const alerts = siblingDiscountAlerts(earlierWithFees, allPresets, orderBy, dismissals).filter((a) => earlierIds.has(a.studentId));

  const names = earlier.length
    ? (await db.selectFrom("students").select(["id", "fullName"]).where("id", "in", earlier.map((e) => e.studentId)).execute())
    : [];
  const schedule = family ? await scheduleOf(db, family.id, academicYearId, currency) : undefined;
  const totals = ledger ? yearNetPaidOf(ledger, academicYearId, currency, today) : null;

  const canGrant =
    can(ctx.actor.grants, "update", "fees", { branchId }) && (await mayGrantDiscount(db, ctx));
  return {
    academicYearId,
    currency,
    children,
    earlierChildren: earlier.map((e) => ({
      studentId: e.studentId,
      fullName: names.find((n) => n.id === e.studentId)?.fullName ?? "",
      siblingOrder: siblingOrder(all, e.studentId, orderBy),
      newlyEligiblePresetIds: alerts.filter((a) => a.studentId === e.studentId).map((a) => a.presetId),
    })),
    presets: allPresets.filter((p) => p.archivedAt === null),
    siblingOrderBy: orderBy,
    defaultSchedule: policy.defaultSchedule,
    hasSchedule: (schedule?.lines.length ?? 0) > 0,
    familySchedule: family && totals ? { lines: schedule?.lines ?? [], ...totals } : null,
    today,
    scheduleStart: await scheduleStartOf(db, academicYearId, today),
    familyAccountId: family?.id ?? null,
    guardianName: guardian?.fullName ?? null,
    canGrantDiscount: canGrant,
  };
}
