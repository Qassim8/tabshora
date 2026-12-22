import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { useAddOpeningBalance } from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import { useAppContext, toBranchFilter } from "@/stores/appContext";
import { useBranches, useSchoolSettings } from "@/hooks/queries";
import type { Id } from "@/shared/schemas";

const Schema = z.object({
  amountMinor: z
    .int()
    .nullable()
    .refine((v) => v !== null && v > 0, "أدخل مبلغاً أكبر من صفر"),
  description: z.string().trim().min(3, "اكتب وصفاً (3 أحرف على الأقل)"),
});
type Values = z.input<typeof Schema>;

/**
 * A debt carried in from before the system (allowOpeningBalance). It is in
 * the selected branch's currency and is covered first by payments.
 */
export function OpeningBalanceSheet({
  familyAccountId,
  onOpenChange,
}: {
  familyAccountId: Id;
  onOpenChange: (open: boolean) => void;
}) {
  const add = useAddOpeningBalance();
  const key = useFormKey();
  const branchId = useAppContext((s) => toBranchFilter(s.branch));
  const branches = useBranches();
  const branch = branches.data?.find((b) => b.id === branchId);
  const school = useSchoolSettings();
  const currency =
    branch?.operatingCurrency ?? school.data?.referenceCurrency ?? "";
  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: { amountMinor: null, description: "رصيد سابق" },
  });
  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      size="sm"
      title="رصيد افتتاحي"
      description={branch ? `على فرع ${branch.name}` : undefined}
      form={form}
      needsBranch
      submitLabel="إضافة الرصيد"
      onSubmit={async (v) => {
        if (!branchId) throw new Error("اختر فرعاً أولاً");
        await add.mutateAsync({
          key,
          input: {
            familyAccountId,
            branchId,
            amountMinor: v.amountMinor ?? 0,
            description: v.description,
          },
        });
        toast.success("تمت إضافة الرصيد الافتتاحي");
        onOpenChange(false);
      }}
    >
      <p className="text-small text-muted-foreground">
        دين على ولي الأمر من قبل استخدام النظام. يُغطّى أولاً من أي دفعة قادمة.
      </p>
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
          />
        )}
      />
      <FormField
        control={form.control}
        name="description"
        label="الوصف"
        required
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
    </FormSheet>
  );
}
