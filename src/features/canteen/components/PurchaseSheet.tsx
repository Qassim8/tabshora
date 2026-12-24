import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import {
  useCreateCanteenPurchase,
  useUpdateCanteenPurchase,
} from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import type {
  CanteenPurchase,
  CurrencyCode,
  Id,
  IsoDate,
} from "@/shared/schemas";
import {
  purchaseSchema,
  purchaseValuesOf,
  toPurchaseInput,
  type PurchaseValues,
} from "../forms/canteen";

/** One invoice bought for the canteen; the week adds its invoices up. */
export function PurchaseSheet({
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
  row?: CanteenPurchase;
  onOpenChange: (open: boolean) => void;
  onSaved: (date: IsoDate) => void;
}) {
  const key = useFormKey();
  const create = useCreateCanteenPurchase();
  const update = useUpdateCanteenPurchase();
  const schema = useMemo(() => purchaseSchema(today), [today]);
  const form = useForm<PurchaseValues>({
    resolver: zodResolver(schema),
    defaultValues: purchaseValuesOf(date, row),
  });

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title={row ? "تعديل فاتورة المشتريات" : "إضافة فاتورة مشتريات"}
      description="ما اشتُري للمقصف. تُجمع فواتير الأسبوع وحدها."
      form={form}
      submitLabel={row ? "حفظ التعديل" : "حفظ الفاتورة"}
      onSubmit={async (v) => {
        const input = toPurchaseInput(v);
        if (row) {
          await update.mutateAsync({ id: row.id, input, key });
          toast.success("عُدّلت الفاتورة");
        } else {
          await create.mutateAsync({
            input: { ...input, branchId: branch.id },
            key,
          });
          toast.success("سُجّلت الفاتورة");
        }
        onOpenChange(false);
        onSaved(v.date);
      }}
    >
      <FormField
        control={form.control}
        name="amountMinor"
        label="المبلغ"
        required
        render={({ field, a11y }) => (
          <MoneyInput
            {...a11y}
            currency={row?.currency ?? branch.currency}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            className="h-11"
            inputClassName="text-lead font-semibold"
          />
        )}
      />
      <FormField
        control={form.control}
        name="description"
        label="ماذا اشتريت؟"
        required
        hint="مثل: عصائر وبسكويت من المورّد"
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
      <FormField
        control={form.control}
        name="date"
        label="تاريخ الشراء"
        required
        render={({ field, a11y }) => (
          <DateInput
            {...a11y}
            value={field.value}
            onChange={(d) => field.onChange(d ?? today)}
            max={today}
          />
        )}
      />
    </FormSheet>
  );
}
