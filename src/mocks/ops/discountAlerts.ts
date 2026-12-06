/**
 * Sibling-discount alerts on a family (DEC-027): who qualifies for a preset
 * under the policy's order, applying one (same rights as any discount) and
 * dismissing one so it does not come back. Callers run writes in
 * `k.transaction`.
 */
import {
  DiscountSuggestionInput,
  type Charge,
  type ChargeAdjustment,
  type DiscountSuggestionDismissal,
  type FamilyAccount,
  type Id,
} from "@/shared/schemas";
import { conflict, notFound, validation } from "@/shared/errors";
import { siblingDiscountAlerts, type SiblingRank } from "@/shared/finance";
import { siblingPositionText } from "@/shared/labels";
import type { MockDb, OpContext } from "../types";
import { writeAudit } from "./audit";
import {
  addDiscount,
  assertMayGrantDiscount,
  childrenOfFamily,
  familyOrThrow,
} from "./family";

const firstEnrolledOn = (db: MockDb, studentId: Id) =>
  db.enrollments
    .filter((e) => e.studentId === studentId)
    .map((e) => e.startDate)
    .sort()[0] ?? "";

/** The payer's children with an active enrollment in the year. */
export function siblingRanks(
  db: MockDb,
  family: FamilyAccount,
  academicYearId: Id,
): SiblingRank[] {
  return childrenOfFamily(db, family)
    .filter((sid) =>
      db.enrollments.some(
        (e) =>
          e.studentId === sid &&
          e.academicYearId === academicYearId &&
          e.status === "active",
      ),
    )
    .flatMap((sid) => {
      const st = db.students.find((s) => s.id === sid);
      return st
        ? [
            {
              studentId: sid,
              studentNumber: st.studentNumber,
              birthDate: st.birthDate,
              firstEnrolledOn: firstEnrolledOn(db, sid),
            },
          ]
        : [];
    });
}

/** The child's active yearly fee charges on this family account. */
export const childFeeCharges = (
  db: MockDb,
  familyId: Id,
  studentId: Id,
  academicYearId: Id,
): Charge[] =>
  db.charges.filter(
    (c) =>
      c.familyAccountId === familyId &&
      c.studentId === studentId &&
      c.academicYearId === academicYearId &&
      c.kind === "fee" &&
      c.lifecycle === "active",
  );

/** Open alerts of the family in a year, ordered by rank. */
export function familyDiscountAlerts(
  db: MockDb,
  family: FamilyAccount,
  academicYearId: Id,
): { studentId: Id; presetId: Id; order: number }[] {
  const children = siblingRanks(db, family, academicYearId).map((r) => {
    const charges = childFeeCharges(db, family.id, r.studentId, academicYearId);
    return {
      ...r,
      currency: charges[0]?.currency ?? null,
      appliedPresetIds: db.chargeAdjustments
        .filter(
          (a) =>
            a.presetId !== null && charges.some((c) => c.id === a.chargeId),
        )
        .map((a) => a.presetId ?? ""),
    };
  });
  return siblingDiscountAlerts(
    children,
    db.discountPresets,
    db.school.financePolicy.siblingOrderBy,
    db.discountSuggestionDismissals.filter(
      (d) =>
        d.familyAccountId === family.id && d.academicYearId === academicYearId,
    ),
  );
}

function openAlertOrThrow(db: MockDb, raw: DiscountSuggestionInput) {
  const parsed = DiscountSuggestionInput.safeParse(raw);
  if (!parsed.success)
    throw validation("بيانات الاقتراح غير صالحة", parsed.error.issues);
  const input = parsed.data;
  const family = familyOrThrow(db, input.familyAccountId);
  const alert = familyDiscountAlerts(db, family, input.academicYearId).find(
    (a) => a.studentId === input.studentId && a.presetId === input.presetId,
  );
  if (!alert) throw conflict("لم يعد هذا الاقتراح قائماً");
  return { input, family, alert };
}

/**
 * Where an alert's discount goes: the child's tuition charge, else the
 * largest (the same target as the fees step). Exposed for the branch check.
 */
export function alertTargetCharge(db: MockDb, raw: DiscountSuggestionInput) {
  const { input } = openAlertOrThrow(db, raw);
  const charges = childFeeCharges(
    db,
    input.familyAccountId,
    input.studentId,
    input.academicYearId,
  );
  const kindOf = (c: Charge) =>
    db.feeItems.find((f) => f.id === c.feeItemId)?.kind;
  const target =
    charges.find((c) => kindOf(c) === "tuition") ??
    [...charges].sort((a, b) => b.amountMinor - a.amountMinor)[0];
  if (!target) throw notFound("رسوم الطالب لهذا العام");
  return target;
}

/** Apply the suggested preset on the child's target charge. */
export function applySuggestedDiscount(
  ctx: OpContext,
  raw: DiscountSuggestionInput,
): ChargeAdjustment {
  const { db } = ctx;
  const { input, alert } = openAlertOrThrow(db, raw);
  const preset = db.discountPresets.find((p) => p.id === input.presetId);
  if (!preset) throw notFound("الخصم الجاهز");
  const target = alertTargetCharge(db, input);
  return addDiscount(ctx, {
    chargeId: target.id,
    kind: preset.kind,
    inputMode: preset.type,
    amountMinor: preset.type === "amount" ? preset.value : null,
    percent: preset.type === "percent" ? preset.value : null,
    presetId: preset.id,
    reason: `${preset.name} (${siblingPositionText(alert.order, db.school.financePolicy.siblingOrderBy)})`,
  });
}

/** Remember that the user ignored this suggestion for this child and year. */
export function dismissSuggestedDiscount(
  ctx: OpContext,
  raw: DiscountSuggestionInput,
): DiscountSuggestionDismissal {
  const { db } = ctx;
  assertMayGrantDiscount(db, ctx.actorId);
  const { input } = openAlertOrThrow(db, raw);
  const target = alertTargetCharge(db, input);
  const row: DiscountSuggestionDismissal = {
    id: ctx.newId(),
    ...input,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    createdBy: ctx.actorId,
  };
  db.discountSuggestionDismissals.push(row);
  writeAudit(ctx, {
    action: "discount_suggestion.dismiss",
    entityType: "family_account",
    entityId: input.familyAccountId,
    branchId: target.branchId,
    after: row,
  });
  return row;
}
