import {
  addToComingLines,
  comingDates,
  presetAmount,
  rescheduleRemaining,
  suggestSchedule,
} from "@/shared/finance";
import type {
  DiscountPreset,
  FamilyFeesDraft,
  FamilyFeesInput,
  ScheduleLine,
} from "@/shared/schemas";

/** One child's fee rows as the fees step holds them. */
export type FeeRow = {
  feeItemId: string;
  name: string;
  kind: string;
  included: boolean;
  amountMinor: number | null;
};
export type FamilyFeesChildValues = { items: FeeRow[]; apply: boolean };
export type FamilyFeesValues = {
  children: FamilyFeesChildValues[];
  /** The dates as edited; null = proposed from the totals. */
  customLines: ScheduleLine[] | null;
  /** «لاحقاً»: no payment dates now. */
  datesLater: boolean;
};

export const feeRowsOf = (child: FamilyFeesDraft["children"][number]): FeeRow[] =>
  child.items.map((i) => ({
    feeItemId: i.feeItemId,
    name: i.name,
    kind: i.kind,
    included: i.priceMinor !== null,
    amountMinor: i.priceMinor,
  }));

const chosen = (rows: readonly FeeRow[]) =>
  rows.filter((r) => r.included && (r.amountMinor ?? 0) > 0);

/** Where a sibling preset lands: tuition, else the largest (same rule as the service). */
export function targetRow(rows: readonly FeeRow[]): FeeRow | undefined {
  const picked = chosen(rows);
  return (
    picked.find((r) => r.kind === "tuition") ??
    [...picked].sort((a, b) => (b.amountMinor ?? 0) - (a.amountMinor ?? 0))[0]
  );
}

export type ChildFeesResult = {
  grossMinor: number;
  discountMinor: number;
  netMinor: number;
  /** What the sibling presets would give, applied or not. */
  offered: { preset: DiscountPreset; amountMinor: number }[];
};

/** A child's fees after the sibling discount (when applied and allowed). */
export function childFeesOf(
  child: FamilyFeesChildValues,
  draft: FamilyFeesDraft["children"][number],
  presets: readonly DiscountPreset[],
  canGrant: boolean,
): ChildFeesResult {
  const grossMinor = chosen(child.items).reduce(
    (s, r) => s + (r.amountMinor ?? 0),
    0,
  );
  const target = targetRow(child.items);
  const offered = target
    ? draft.suggestedPresetIds.flatMap((id) => {
        const preset = presets.find((p) => p.id === id);
        return preset
          ? [
              {
                preset,
                amountMinor: -presetAmount(preset, target.amountMinor ?? 0),
              },
            ]
          : [];
      })
    : [];
  const discountMinor =
    child.apply && canGrant
      ? offered.reduce((s, o) => s + o.amountMinor, 0)
      : 0;
  return {
    grossMinor,
    discountMinor,
    netMinor: grossMinor - discountMinor,
    offered,
  };
}

export type FamilyTotals = {
  grossMinor: number;
  discountMinor: number;
  netMinor: number;
  perChild: ChildFeesResult[];
};

export function familyTotalsOf(
  v: Pick<FamilyFeesValues, "children">,
  draft: FamilyFeesDraft,
): FamilyTotals {
  const perChild = v.children.map((c, i) => {
    const d = draft.children[i];
    return d
      ? childFeesOf(c, d, draft.presets, draft.canGrantDiscount)
      : { grossMinor: 0, discountMinor: 0, netMinor: 0, offered: [] };
  });
  const sum = (f: (r: ChildFeesResult) => number) =>
    perChild.reduce((s, r) => s + f(r), 0);
  return {
    grossMinor: sum((r) => r.grossMinor),
    discountMinor: sum((r) => r.discountMinor),
    netMinor: sum((r) => r.netMinor),
    perChild,
  };
}

/** The family's year once these children are in: earlier fees plus these. */
export function familyYearOf(draft: FamilyFeesDraft, newNetMinor: number) {
  const fam = draft.familySchedule;
  return {
    netMinor: (fam?.netMinor ?? 0) + newNetMinor,
    paidMinor: fam?.paidMinor ?? 0,
    current: fam?.lines ?? [],
  };
}

/**
 * The dates proposed over the whole family's total (DEC-026): an existing
 * schedule takes the extra on its coming dates (what is overdue stays
 * overdue); a family with none gets the school's default plan.
 */
export function proposedFamilyLines(
  draft: FamilyFeesDraft,
  newNetMinor: number,
): ScheduleLine[] {
  const { netMinor, paidMinor, current } = familyYearOf(draft, newNetMinor);
  if (netMinor <= 0) return [];
  if (current.length > 0) {
    const extra = netMinor - current.reduce((t, l) => t + l.amountMinor, 0);
    return extra >= 0
      ? addToComingLines(current, extra, draft.today)
      : rescheduleRemaining(
          current,
          netMinor,
          paidMinor,
          comingDates(current, netMinor, paidMinor, draft.today),
        );
  }
  const d = draft.defaultSchedule;
  const plan = suggestSchedule(
    Math.max(0, netMinor - paidMinor),
    d.mode,
    d.count,
    d.intervalMonths,
    draft.scheduleStart,
  );
  if (paidMinor <= 0 || plan.length === 0) return plan;
  return [
    { dueDate: draft.today, amountMinor: paidMinor, label: "ما دُفع" },
    ...plan,
  ];
}

export const familyLinesOf = (v: FamilyFeesValues, draft: FamilyFeesDraft) =>
  v.customLines ??
  proposedFamilyLines(draft, familyTotalsOf(v, draft).netMinor);

/** What the service receives; throws a message that says what to fix. */
export function toFamilyFeesInput(
  v: FamilyFeesValues,
  draft: FamilyFeesDraft,
): FamilyFeesInput {
  v.children.forEach((c) => {
    if (chosen(c.items).length === 0)
      throw new Error("اختر نوع رسوم واحداً على الأقل لكل ابن واكتب مبلغه");
  });
  const totals = familyTotalsOf(v, draft);
  const lines = familyLinesOf(v, draft);
  const { netMinor } = familyYearOf(draft, totals.netMinor);
  if (!v.datesLater && lines.reduce((s, l) => s + l.amountMinor, 0) > netMinor)
    throw new Error(
      "مجموع مواعيد الدفع أكبر من المطلوب بعد تغيير الرسوم؛ اضغط «إعادة حساب المواعيد».",
    );
  const noDates = lines.length === 0 && !draft.hasSchedule;
  return {
    children: v.children.map((c) => ({
      items: chosen(c.items).map((r) => ({
        feeItemId: r.feeItemId,
        amountMinor: r.amountMinor ?? 0,
      })),
      applySiblingDiscount: c.apply && draft.canGrantDiscount,
    })),
    schedule: v.datesLater ? "keep" : noDates ? "default" : "keep",
    scheduleLines: v.datesLater || noDates ? null : lines,
  };
}
