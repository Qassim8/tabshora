import { useMemo } from "react";
import { useForm, useWatch, type Control } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { Textarea } from "@/components/ui/textarea";
import { useCloseCashDay } from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import { cn } from "@/lib/utils";
import { closingFigures } from "@/shared/cashDay";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { CashDayView } from "@/shared/schemas";

const CloseValues = z.object({
  countedMinor: z.int().nullable(),
  handedOverMinor: z.int().nullable(),
  notes: z.string(),
});
type CloseValues = z.infer<typeof CloseValues>;

const figuresOf = (expectedMinor: number, v: Partial<CloseValues>) =>
  closingFigures({
    expectedMinor,
    countedMinor: v.countedMinor ?? 0,
    handedOverMinor: v.handedOverMinor ?? 0,
    notes: v.notes ?? null,
  });

/**
 * «إقفال اليوم»: the counted cash against the expected; the difference
 * (surplus or shortage) shows as the user types and then needs a note.
 * «المُسلَّم للإدارة» is optional (0 by default); what is left opens the
 * next day, which serves a daily or a weekly hand-over alike.
 */
export function CloseDaySheet({
  view,
  onOpenChange,
  onClosed,
}: {
  view: CashDayView;
  onOpenChange: (open: boolean) => void;
  onClosed?: () => void;
}) {
  const key = useFormKey();
  const close = useCloseCashDay();
  const expected = view.summary.expectedMinor;
  const cur = view.cashbox.currency;
  const schema = useMemo(
    () =>
      CloseValues.superRefine((v, ctx) => {
        if (v.countedMinor === null) {
          ctx.addIssue({
            code: "custom",
            path: ["countedMinor"],
            message: "اكتب المبلغ الذي عددته في الصندوق",
          });
          return;
        }
        const f = figuresOf(expected, v);
        if (!f.issue) return;
        ctx.addIssue({
          code: "custom",
          path: [f.issue.includes("ملاحظة") ? "notes" : "handedOverMinor"],
          message: f.issue,
        });
      }),
    [expected],
  );
  const form = useForm<CloseValues>({
    resolver: zodResolver(schema),
    defaultValues: { countedMinor: null, handedOverMinor: null, notes: "" },
  });
  const isToday = view.date === view.today;

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title={isToday ? "إقفال اليوم" : `إقفال يوم ${formatDateAr(view.date)}`}
      description="عُدّ النقد في الصندوق واكتب المبلغ. بعد الإقفال لا يُسجَّل نقد بتاريخ هذا اليوم."
      form={form}
      submitLabel="إقفال اليوم"
      onSubmit={async (v) => {
        await close.mutateAsync({
          input: {
            cashboxId: view.cashbox.id,
            date: view.date,
            countedMinor: v.countedMinor ?? 0,
            handedOverMinor: v.handedOverMinor ?? 0,
            notes: v.notes.trim() || null,
          },
          key,
        });
        toast.success(
          isToday ? "أُقفل اليوم" : `أُقفل يوم ${formatDateAr(view.date)}`,
        );
        onOpenChange(false);
        onClosed?.();
      }}
    >
      <div className="flex items-baseline justify-between gap-3 rounded-xl bg-primary-subtle p-4">
        <span className="text-small text-muted-foreground">
          المتوقع في الصندوق
        </span>
        <MoneyText
          value={money(expected, cur)}
          className="text-title font-bold text-primary"
        />
      </div>
      <FormField
        control={form.control}
        name="countedMinor"
        label="المبلغ المعدود"
        required
        render={({ field, a11y }) => (
          <MoneyInput
            {...a11y}
            currency={cur}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputClassName="text-lead font-semibold"
          />
        )}
      />
      <Difference control={form.control} expected={expected} currency={cur} />
      <FormField
        control={form.control}
        name="handedOverMinor"
        label="المُسلَّم للإدارة"
        hint="اختياري. ما يُسلَّم للإدارة أو يودَع في البنك؛ الباقي يبدأ به اليوم التالي."
        render={({ field, a11y }) => (
          <MoneyInput
            {...a11y}
            currency={cur}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
          />
        )}
      />
      <FormField
        control={form.control}
        name="notes"
        label="ملاحظة"
        hint="مطلوبة إن وُجد فرق."
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={2} />}
      />
    </FormSheet>
  );
}

function Difference({
  control,
  expected,
  currency,
}: {
  control: Control<CloseValues>;
  expected: number;
  currency: string;
}) {
  const v = useWatch({ control });
  if (v.countedMinor === null || v.countedMinor === undefined) return null;
  const f = figuresOf(expected, v);
  const d = f.differenceMinor;
  return (
    <dl className="grid grid-cols-2 gap-3" aria-live="polite">
      <div
        className={cn(
          "grid gap-1 rounded-lg p-3",
          d === 0 ? "bg-success-subtle" : "bg-destructive-subtle",
        )}
      >
        <dt className="text-small text-muted-foreground">
          {d === 0 ? "الفرق" : d < 0 ? "عجز" : "زيادة"}
        </dt>
        <dd
          className={cn(
            "text-lead font-bold",
            d === 0 ? "text-success" : "text-destructive",
          )}
        >
          {d === 0 ? (
            "مطابق للمتوقع"
          ) : (
            <MoneyText value={money(Math.abs(d), currency)} />
          )}
        </dd>
      </div>
      <div className="grid gap-1 rounded-lg bg-muted/60 p-3">
        <dt className="text-small text-muted-foreground">
          يبدأ به اليوم التالي
        </dt>
        <dd className="text-lead font-bold">
          <MoneyText value={money(Math.max(0, f.carriedMinor), currency)} />
        </dd>
      </div>
    </dl>
  );
}
