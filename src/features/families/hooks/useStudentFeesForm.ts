import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { siblingPositionText } from "@/shared/labels";
import type {
  DiscountPreset,
  StudentFeesDraft,
  StudentFeesInput,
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
        amountMinor: z.int().nullable(),
      }),
    ),
    acceptedPresetIds: z.array(z.string()),
    schedule: z.enum(["default", "redistribute", "keep"]),
  })
  .superRefine((v, ctx) => {
    v.items.forEach((item, i) => {
      if (item.included && (item.amountMinor === null || item.amountMinor <= 0))
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "amountMinor"],
          message: "أدخل المبلغ",
        });
    });
  });
export type FeesFormValues = z.infer<typeof FeesForm>;

/** The item a sibling/scholarship preset applies to: tuition, else the largest. */
export function targetItem(items: FeesFormValues["items"]) {
  const included = items.filter((i) => i.included && (i.amountMinor ?? 0) > 0);
  return (
    included.find((i) => i.kind === "tuition") ??
    [...included].sort((a, b) => (b.amountMinor ?? 0) - (a.amountMinor ?? 0))[0]
  );
}

export const suggestionsOf = (draft: StudentFeesDraft) =>
  draft.suggestedPresetIds
    .filter((id) => !draft.appliedPresetIds.includes(id))
    .map((id) => draft.presets.find((p) => p.id === id))
    .filter((p): p is DiscountPreset => p !== undefined);

/**
 * The fees form of one student: yearly items pre-filled from the price list
 * and editable (DEC-025), suggested discounts accepted or ignored, and what
 * happens to the family's schedule (DEC-026). `toInput` maps the values to
 * the service input.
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
        amountMinor: i.currentMinor ?? i.priceMinor,
      })),
      acceptedPresetIds: [],
      schedule: draft.hasSchedule ? "redistribute" : "default",
    }),
    [draft],
  );
  const form = useForm<FeesFormValues>({
    resolver: zodResolver(FeesForm),
    defaultValues: defaults,
  });
  const toInput = (v: FeesFormValues): StudentFeesInput => {
    const chosen = v.items.filter((i) => i.included && i.amountMinor !== null);
    if (chosen.length === 0) throw new Error("اختر بنداً واحداً على الأقل");
    const tgt = targetItem(v.items);
    if (draft.studentId === null || draft.enrollmentId === null)
      throw new Error("احفظ الطالب أولاً");
    return {
      studentId: draft.studentId,
      enrollmentId: draft.enrollmentId,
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
      schedule: v.schedule,
      scheduleLines: null,
    };
  };
  return { form, toInput };
}
