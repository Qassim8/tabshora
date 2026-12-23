import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useCreateExpense,
  useExpenseCategories,
  useUpdateExpense,
} from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import { cn } from "@/lib/utils";
import { ExpenseMethod, type Expense, type IsoDate } from "@/shared/schemas";
import {
  emptyExpense,
  expenseMethodLabels,
  expenseSchema,
  expenseValuesOf,
  toExpenseInput,
  type ExpenseValues,
} from "../forms/expense";

/**
 * «إضافة مصروف»: three fields in sight (category, amount, description);
 * the method (cash by default) and the date (today) wait under «تفاصيل
 * أكثر» (DEC-028). The same sheet edits an expense while its day is open.
 */
export function ExpenseSheet({
  cashboxId,
  currency,
  today,
  expense,
  onOpenChange,
}: {
  cashboxId: string;
  currency: string;
  today: IsoDate;
  /** Given: edit it. */
  expense?: Expense;
  onOpenChange: (open: boolean) => void;
}) {
  const categories = useExpenseCategories();
  const key = useFormKey();
  const create = useCreateExpense();
  const update = useUpdateExpense();
  const schema = useMemo(() => expenseSchema(today), [today]);
  const form = useForm<ExpenseValues>({
    resolver: zodResolver(schema),
    defaultValues: expense ? expenseValuesOf(expense) : emptyExpense(today),
  });
  const offered = (categories.data?.categories ?? []).filter(
    (c) => c.archivedAt === null || c.id === expense?.categoryId,
  );

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title={expense ? "تعديل المصروف" : "إضافة مصروف"}
      description={
        expense
          ? "يُعدَّل المصروف ما دام يومه غير مقفل."
          : "ما دُفع من الصندوق: يُخصم من نقد اليوم."
      }
      form={form}
      submitLabel={expense ? "حفظ التعديل" : "حفظ المصروف"}
      onSubmit={async (v) => {
        const input = toExpenseInput(v, cashboxId);
        if (expense) {
          await update.mutateAsync({ id: expense.id, input, key });
          toast.success("عُدّل المصروف");
        } else {
          await create.mutateAsync({ input, key });
          toast.success("سُجّل المصروف");
        }
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="categoryId"
        label="التصنيف"
        required
        render={({ field, a11y }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger {...a11y} className="w-full">
              <SelectValue placeholder="اختر التصنيف" />
            </SelectTrigger>
            <SelectContent>
              {offered.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      <FormField
        control={form.control}
        name="amountMinor"
        label="المبلغ"
        required
        render={({ field, a11y }) => (
          <MoneyInput
            {...a11y}
            currency={currency}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputClassName="text-lead font-semibold"
          />
        )}
      />
      <FormField
        control={form.control}
        name="description"
        label="الوصف"
        required
        hint="مثل: فاتورة الكهرباء لشهر ديسمبر"
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
      <CollapsibleSection
        title="تفاصيل أكثر"
        description="طريقة الدفع والتاريخ"
        defaultOpen={
          !!expense && (expense.method !== "cash" || expense.date !== today)
        }
      >
        <FormField
          control={form.control}
          name="method"
          label="طريقة الدفع"
          hint="التحويل لا يُخصم من نقد الصندوق."
          render={({ field, a11y }) => (
            <div
              role="radiogroup"
              aria-labelledby={`${a11y.id}-label`}
              id={a11y.id}
              className="grid grid-cols-2 gap-2"
            >
              {ExpenseMethod.options.map((m) => {
                const on = field.value === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => field.onChange(m)}
                    className={cn(
                      "min-h-11 rounded-xl border-2 px-3 text-small font-semibold transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                      on
                        ? "border-primary bg-primary-subtle text-primary"
                        : "bg-card hover:bg-accent",
                    )}
                  >
                    {expenseMethodLabels[m]}
                  </button>
                );
              })}
            </div>
          )}
        />
        <FormField
          control={form.control}
          name="date"
          label="التاريخ"
          hint="يوم سابق مقبول ما لم يُقفل."
          render={({ field, a11y }) => (
            <DateInput
              {...a11y}
              value={field.value}
              onChange={(d) => field.onChange(d ?? today)}
              max={today}
            />
          )}
        />
      </CollapsibleSection>
    </FormSheet>
  );
}
