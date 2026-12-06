import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useCreateBranch,
  useCurrencies,
  useSchoolSettings,
  useUpdateBranch,
} from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { genderPolicyLabels } from "@/shared/labels";
import {
  callingCodeLabel,
  CALLING_CODE_OPTIONS,
  TIMEZONE_OPTIONS,
  timezoneLabel,
} from "@/shared/regional";
import { GenderPolicy, type BranchAdminItem } from "@/shared/schemas";
import {
  branchFormDefaults,
  BranchFormSchema,
  INHERIT,
  toBranchInput,
  type BranchFormOutput,
  type BranchFormValues,
} from "./branchForm";

type Props = {
  /** null = a new branch. */
  branch: BranchAdminItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function BranchSheet({ branch, open, onOpenChange }: Props) {
  const create = useCreateBranch();
  const update = useUpdateBranch();
  const school = useSchoolSettings();
  const currencies = useCurrencies();
  const multiCurrency = useModule("multi_currency");
  const form = useForm<BranchFormValues, unknown, BranchFormOutput>({
    resolver: zodResolver(BranchFormSchema),
    defaultValues: branchFormDefaults(branch),
  });
  const codeLocked = branch?.codeLocked ?? false;
  const typedCode = useWatch({ control: form.control, name: "code" });

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={branch ? `تعديل ${branch.name}` : "فرع جديد"}
      description="الاسم والرمز وسياسة القبول، والباقي يرث من إعدادات المدرسة."
      size="lg"
      schoolWide
      form={form}
      onSubmit={async (v) => {
        const input = toBranchInput(v, branch?.managerEmployeeId ?? null);
        if (branch) await update.mutateAsync({ id: branch.id, input });
        else await create.mutateAsync(input);
        toast.success(branch ? "تم حفظ الفرع" : "تمت إضافة الفرع");
        onOpenChange(false);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        <FormField
          control={form.control}
          name="name"
          label="اسم الفرع"
          required
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={form.control}
          name="code"
          label="الرمز"
          required
          hint={codeLocked ? undefined : "لا يتغير بعد أول إيصال."}
          render={({ field, a11y }) => (
            <Input
              {...field}
              {...a11y}
              dir="ltr"
              className="text-end uppercase"
              maxLength={6}
              autoComplete="off"
              disabled={codeLocked}
              onChange={(e) =>
                field.onChange(
                  e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                )
              }
            />
          )}
        />
      </div>
      {codeLocked ? (
        <Notice tone="info" title="رمز الفرع مقفل">
          صدرت إيصالات بهذا الرمز، فهو يظهر في أرقامها (
          <bdi dir="ltr">RCPT-{branch?.code}-…</bdi>) ولا يتغير حفاظاً على
          السجلات.
        </Notice>
      ) : (
        <p className="-mt-2 text-caption text-muted-foreground">
          يظهر الرمز في أرقام الإيصالات:{" "}
          <bdi dir="ltr" className="tabular">
            RCPT-{typedCode || "XXX"}-000001
          </bdi>
        </p>
      )}

      <FormField
        control={form.control}
        name="genderPolicy"
        label="سياسة الجنس"
        required
        hint="تحدد الشعب المسموح إنشاؤها في الفرع."
        render={({ field, a11y }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger {...a11y} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GenderPolicy.options.map((o) => (
                <SelectItem key={o} value={o}>
                  {genderPolicyLabels[o]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />

      <FormField
        control={form.control}
        name="address"
        label="العنوان"
        render={({ field, a11y }) => (
          <Input {...field} {...a11y} autoComplete="off" />
        )}
      />
      <FormField
        control={form.control}
        name="phone"
        label="الهاتف"
        render={({ field, a11y }) => <PhoneInput {...field} {...a11y} />}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="timezone"
          label="المنطقة الزمنية"
          render={({ field, a11y }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={INHERIT}>
                  من المدرسة ({timezoneLabel(school.data?.timezone ?? "")})
                </SelectItem>
                {TIMEZONE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        <FormField
          control={form.control}
          name="defaultCountryCode"
          label="رمز الدولة للهاتف"
          render={({ field, a11y }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={INHERIT}>
                  من المدرسة (
                  {callingCodeLabel(school.data?.defaultCountryCode ?? "")})
                </SelectItem>
                {CALLING_CODE_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      {multiCurrency && (
        <FormField
          control={form.control}
          name="operatingCurrency"
          label="عملة الفرع"
          hint="تغييرها يؤثر على العمليات الجديدة فقط."
          render={({ field, a11y }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger {...a11y} className="w-full sm:w-72">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={INHERIT}>
                  عملة المدرسة ({school.data?.referenceCurrency})
                </SelectItem>
                {(currencies.data ?? [])
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.nameAr} ({c.code})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          )}
        />
      )}
    </FormSheet>
  );
}
