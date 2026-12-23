import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  addToComingLines,
  comingDates,
  presetAmount,
  rescheduleRemaining,
  suggestSchedule,
} from "@/shared/finance";
import { siblingPositionText } from "@/shared/labels";
import {
  ScheduleLine,
  type DiscountPreset,
  type RegistrationFeesInput,
  type StudentFeesDraft,
  type StudentFeesInput,
} from "@/shared/schemas";

const FeesForm = z
  .object({
    items: z.array(
      z.object({
        feeItemId: z.string(),
        name: z.string(),
        kind: z.string(),
        included: z.boolean(),
        /** Already charged: it can be changed, not removed here. */
        locked: z.boolean(),
        /** Billed before a payer change: part of the amount, never changed here. */
        frozenMinor: z.int(),
        amountMinor: z.int().nullable(),
      }),
    ),
    acceptedPresetIds: z.array(z.string()),
    /** The payment dates as edited here; null = proposed from the fees. */
    customLines: z.array(ScheduleLine).nullable(),
  })
  .superRefine((v, ctx) => {
    v.items.forEach((item, i) => {
      if (item.included && (item.amountMinor === null || item.amountMinor <= 0))
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "amountMinor"],
          message: "اكتب المبلغ، أو أزل علامة الاختيار عن هذه الرسوم",
        });
      else if (item.included && (item.amountMinor ?? 0) < item.frozenMinor)
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "amountMinor"],
          message:
            "المبلغ أقل من المسجّل قبل تغيير ولي الأمر الدافع؛ اكتب مثله أو أكثر",
        });
    });
  });
export type FeesFormValues = z.infer<typeof FeesForm>;

/** The current payer's part of an item: a new discount is on it alone. */
export const payerPart = (i: FeesFormValues["items"][number]) =>
  (i.amountMinor ?? 0) - i.frozenMinor;

/** The item a sibling/scholarship preset applies to: tuition, else the largest. */
export function targetItem(items: FeesFormValues["items"]) {
  const included = items.filter((i) => i.included && payerPart(i) > 0);
  return (
    included.find((i) => i.kind === "tuition") ??
    [...included].sort((a, b) => payerPart(b) - payerPart(a))[0]
  );
}

export const suggestionsOf = (draft: StudentFeesDraft) =>
  draft.suggestedPresetIds
    .filter((id) => !draft.appliedPresetIds.includes(id))
    .map((id) => draft.presets.find((p) => p.id === id))
    .filter((p): p is DiscountPreset => p !== undefined);

type FeesValuesLike = Pick<FeesFormValues, "items" | "acceptedPresetIds">;

/**
 * What this student will owe for the year: what they owe now, plus what the
 * step changes (discounts granted before are already in the first part).
 */
export function studentNetOf(v: FeesValuesLike, draft: StudentFeesDraft) {
  const before = new Map(draft.items.map((i) => [i.feeItemId, i.currentMinor ?? 0]));
  const change = v.items
    .filter((i) => i.included)
    .reduce(
      (s, i) => s + (i.amountMinor ?? 0) - (before.get(i.feeItemId) ?? 0),
      0,
    );
  const target = targetItem(v.items);
  const discount =
    target && draft.canGrantDiscount
      ? suggestionsOf(draft)
          .filter((p) => v.acceptedPresetIds.includes(p.id))
          .reduce((s, p) => s + presetAmount(p, payerPart(target)), 0)
      : 0;
  return {
    discountMinor: discount,
    netMinor: draft.studentNetMinor + change + discount,
  };
}

/** The payer's year once this student's fees are in (the family-wide dates). */
export function payerYearOf(draft: StudentFeesDraft, studentNetMinor: number) {
  const fam = draft.familySchedule;
  return {
    netMinor: (fam?.netMinor ?? 0) - draft.studentNetMinor + studentNetMinor,
    paidMinor: fam?.paidMinor ?? 0,
    current: fam?.lines ?? [],
  };
}

/**
 * The payment dates proposed for the payer's year: their current dates with
 * what is left spread over the coming ones; without dates yet, the school's
 * default plan from the first due date.
 */
export function proposedLines(
  draft: StudentFeesDraft,
  studentNetMinor: number,
): ScheduleLine[] {
  const { netMinor, paidMinor, current } = payerYearOf(draft, studentNetMinor);
  if (netMinor <= 0) return [];
  if (current.length > 0) {
    const extra = netMinor - current.reduce((t, l) => t + l.amountMinor, 0);
    // More to pay (a new child, a raise): onto the coming dates only, so what
    // is overdue stays overdue. Less: spread the new total over the dates.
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
  // Already paid something without dates: that part keeps a line today.
  return [
    { dueDate: draft.today, amountMinor: paidMinor, label: "ما دُفع" },
    ...plan,
  ];
}

/** The dates shown and saved: the edited ones, else the proposal. */
export const linesOf = (v: FeesFormValues, draft: StudentFeesDraft) =>
  v.customLines ?? proposedLines(draft, studentNetOf(v, draft).netMinor);

/**
 * The fees form of one student: yearly fees pre-filled from the grade prices
 * and editable (DEC-025), suggested discounts accepted or ignored, and the
 * payer's payment dates for the year (DEC-026/028). The same form serves the
 * registration's fees step and the profile's fees sheet.
 */
export function useStudentFeesForm(draft: StudentFeesDraft) {
  const defaults = useMemo<FeesFormValues>(
    () => ({
      items: draft.items.map((i) => ({
        feeItemId: i.feeItemId,
        name: i.name,
        kind: i.kind,
        included: i.currentMinor !== null || i.priceMinor !== null,
        locked: i.currentMinor !== null,
        frozenMinor: i.frozenMinor,
        amountMinor: i.currentMinor ?? i.priceMinor,
      })),
      acceptedPresetIds: [],
      customLines: null,
    }),
    [draft],
  );
  const form = useForm<FeesFormValues>({
    resolver: zodResolver(FeesForm),
    defaultValues: defaults,
  });

  /** Without the student's ids (registration saves them together). */
  const toFeesInput = (v: FeesFormValues): RegistrationFeesInput => {
    const chosen = v.items.filter((i) => i.included && i.amountMinor !== null);
    if (chosen.length === 0)
      throw new Error("اختر نوع رسوم واحداً على الأقل واكتب مبلغه");
    const tgt = targetItem(v.items);
    const net = studentNetOf(v, draft).netMinor;
    const lines = linesOf(v, draft);
    const { netMinor } = payerYearOf(draft, net);
    if (lines.reduce((s, l) => s + l.amountMinor, 0) > netMinor)
      throw new Error(
        "مجموع مواعيد الدفع أكبر من المطلوب بعد تغيير الرسوم؛ اضغط «إعادة حساب المواعيد».",
      );
    const noDates = lines.length === 0 && !draft.hasSchedule;
    return {
      items: chosen.map((i) => ({
        feeItemId: i.feeItemId,
        amountMinor: i.amountMinor ?? 0,
      })),
      discounts:
        tgt && draft.canGrantDiscount
          ? suggestionsOf(draft)
              .filter((p) => v.acceptedPresetIds.includes(p.id))
              .map((p) => ({
                feeItemId: tgt.feeItemId,
                kind: p.kind,
                inputMode: p.type,
                amountMinor: p.type === "amount" ? Math.round(p.value) : null,
                percent: p.type === "percent" ? p.value : null,
                presetId: p.id,
                reason: `${p.name} (${siblingPositionText(draft.siblingOrder, draft.siblingOrderBy)})`,
              }))
          : [],
      schedule: noDates ? "default" : "keep",
      scheduleLines: noDates ? null : lines,
    };
  };

  const toInput = (v: FeesFormValues): StudentFeesInput => {
    if (draft.studentId === null || draft.enrollmentId === null)
      throw new Error("احفظ الطالب أولاً");
    return {
      ...toFeesInput(v),
      studentId: draft.studentId,
      enrollmentId: draft.enrollmentId,
    };
  };
  return { form, toInput, toFeesInput };
}
