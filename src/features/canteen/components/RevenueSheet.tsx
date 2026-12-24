import { useMemo } from "react";
import { useForm, useWatch, type Control } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { Textarea } from "@/components/ui/textarea";
import {
  useCreateCanteenRevenue,
  useUpdateCanteenRevenue,
} from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type {
  CanteenRevenue,
  CurrencyCode,
  Id,
  IsoDate,
} from "@/shared/schemas";
import {
  revenueSchema,
  revenueValuesOf,
  toRevenueInput,
  type RevenueValues,
} from "../forms/canteen";

/**
 * A day's revenue: what was counted in paper and in coins, added up while
 * typing. Given `row`, it corrects that day instead.
 */
export function RevenueSheet({
  branch,
  date,
  today,
  row,
  onOpenChange,
  onSaved,
}: {
  branch: { id: Id; currency: CurrencyCode };
  date: IsoDate;
  today: IsoDate;
  row?: CanteenRevenue;
  onOpenChange: (open: boolean) => void;
  onSaved: (date: IsoDate) => void;
}) {
  const key = useFormKey();
  const create = useCreateCanteenRevenue();
  const update = useUpdateCanteenRevenue();
  const schema = useMemo(() => revenueSchema(today), [today]);
  const form = useForm<RevenueValues>({
    resolver: zodResolver(schema),
    defaultValues: revenueValuesOf(date, row),
  });
  const chosen = useWatch({ control: form.control, name: "date" });
  const currency = row?.currency ?? branch.currency;

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title={`إيراد ${formatDateAr(chosen)}`}
      description="عُدّ نقد المقصف في نهاية اليوم واكتب مبلغ الورق ومبلغ الحديد."
      form={form}
      submitLabel={row ? "حفظ التعديل" : "حفظ الإيراد"}
      onSubmit={async (v) => {
        const input = toRevenueInput(v);
        if (row) {
          await update.mutateAsync({ id: row.id, input, key });
          toast.success("عُدّل الإيراد");
        } else {
          await create.mutateAsync({
            input: { ...input, branchId: branch.id },
            key,
          });
          toast.success("سُجّل الإيراد");
        }
        onOpenChange(false);
        onSaved(v.date);
      }}
    >
      {(
        [
          ["paperMinor", "الورق", "مجموع العملات الورقية"],
          ["coinsMinor", "الحديد", "مجموع العملات المعدنية"],
        ] as const
      ).map(([name, label, hint]) => (
        <FormField
          key={name}
          control={form.control}
          name={name}
          label={label}
          hint={hint}
          render={({ field, a11y }) => (
            <MoneyInput
              {...a11y}
              currency={currency}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              className="h-11"
              inputClassName="text-lead font-semibold"
            />
          )}
        />
      ))}
      <Sum control={form.control} currency={currency} />
      <CollapsibleSection title="تفاصيل أكثر" description="التاريخ وملاحظة">
        <FormField
          control={form.control}
          name="date"
          label="التاريخ"
          render={({ field, a11y }) => (
            <DateInput
              {...a11y}
              value={field.value}
              onChange={(d) => field.onChange(d ?? today)}
              max={today}
            />
          )}
        />
        <FormField
          control={form.control}
          name="notes"
          label="ملاحظة"
          render={({ field, a11y }) => (
            <Textarea {...field} {...a11y} rows={2} />
          )}
        />
      </CollapsibleSection>
    </FormSheet>
  );
}

function Sum({
  control,
  currency,
}: {
  control: Control<RevenueValues>;
  currency: CurrencyCode;
}) {
  const [paper, coins] = useWatch({
    control,
    name: ["paperMinor", "coinsMinor"],
  });
  return (
    <div
      aria-live="polite"
      className="flex items-baseline justify-between gap-3 rounded-xl bg-primary-subtle p-4"
    >
      <span className="text-small text-muted-foreground">مجموع اليوم</span>
      <MoneyText
        value={money((paper ?? 0) + (coins ?? 0), currency)}
        className="text-title font-bold text-primary"
      />
    </div>
  );
}
