import { useId, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Form, FormRootError } from "@/components/ui/form";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { PageSection } from "@/components/ui/page-section";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { SubmitButton } from "@/components/ui/submit-button";
import { Switch } from "@/components/ui/switch";
import { useSchoolSettings, useUpdateFinancePolicy } from "@/hooks/queries";
import {
  refundPolicyLabels,
  siblingOrderByLabels,
  withdrawalPolicyLabels,
} from "@/shared/labels";
import { changedFields } from "@/shared/patch";
import { formatPhoneDisplay, normalizePhone } from "@/shared/phone";
import {
  FinancePolicy,
  RefundPolicy,
  SiblingOrderBy,
  WithdrawalPolicy,
} from "@/shared/schemas";

/** One line each: what the choice does to a family's account. */
const withdrawalHelp: Record<WithdrawalPolicy, string> = {
  keep_full:
    "رسوم الطالب المنسحب تبقى كاملة، والمتبقي منها دين على ولي الأمر يظهر في المتأخرات.",
  waive_unpaid:
    "عند الانسحاب يُضاف خصم «إعفاء عند الانسحاب» بقيمة غير المدفوع من رسومه، فلا يبقى عليه شيء.",
};
const refundHelp: Record<RefundPolicy, string> = {
  none: "لا رصيد دائن: يُرفض الدفع الزائد والخصم أو الإلغاء الذي يجعل المدفوع أكبر من الرسوم.",
  manual:
    "يُسمح بالزائد بعد خصم أو إلغاء، ويبقى معلقاً حتى يُسجَّل الاسترداد من وحدة التحصيل.",
  family_credit:
    "الزائد يصبح رصيداً لولي الأمر يُستخدم تلقائياً على رسوم أبنائه القادمة.",
};
const siblingOrderHelp: Record<SiblingOrderBy, string> = {
  enrollment:
    "الابن الرابع هو رابع من سُجِّل من أبناء ولي الأمر في المدرسة (بأول تسجيل لكل ابن)، وعند التساوي برقم الطالب.",
  age: "الابن الرابع هو الرابع عمراً من الأكبر؛ تسجيل ابن أكبر لاحقاً قد يجعل الخصم مستحقاً لأخ مسجل من قبل، فيظهر تنبيه في صفحة ولي الأمر.",
};

const scheduleModes = [
  {
    value: "installments",
    label: "دفعات",
    help: "تُنشأ مواعيد دفع بعدد الدفعات أدناه عند تحديد أول رسوم في العام.",
  },
  {
    value: "single",
    label: "دفعة واحدة",
    help: "تستحق الرسوم كلها في أول العام.",
  },
  {
    value: "none",
    label: "بلا جدول",
    help: "لا متأخرات تُحسب؛ يظهر المتبقي فقط حتى تُحدَّد مواعيد الدفع.",
  },
] as const;

function Choice({
  id,
  value,
  label,
  help,
}: {
  id: string;
  value: string;
  label: string;
  help: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border p-3">
      <RadioGroupItem value={value} id={id} className="mt-0.5" />
      <Label htmlFor={id} className="grid gap-1">
        {label}
        <span className="text-small font-normal text-muted-foreground">
          {help}
        </span>
      </Label>
    </div>
  );
}

/** The Bankak rate is shown, never edited: each payment writes its own (DEC-046). */
const EditablePolicy = FinancePolicy.omit({ lastBankakRate: true });
type EditablePolicy = z.infer<typeof EditablePolicy>;
const editable = (policy: FinancePolicy): EditablePolicy =>
  EditablePolicy.parse(policy);

/** The school's finance policies (DEC-027): settings, not code. */
export function PoliciesSection({
  policy,
  roles,
  canEdit,
}: {
  policy: FinancePolicy;
  roles: { key: string; name: string }[];
  canEdit: boolean;
}) {
  const formId = useId();
  const update = useUpdateFinancePolicy();
  const countryCode = useSchoolSettings().data?.defaultCountryCode;
  // What the form was opened with: only what differs from it is saved.
  const [opened, setOpened] = useState(() => editable(policy));
  const form = useForm<EditablePolicy>({
    resolver: zodResolver(EditablePolicy),
    defaultValues: opened,
  });
  const [mode, grantRoles] = useWatch({
    control: form.control,
    name: ["defaultSchedule.mode", "discountGrantRoles"],
  });

  return (
    <FormProvider {...form}>
      <PageSection
        title="سياسات المالية"
        description="تطبَّق على كل الفروع، وتُقرأ عند كل عملية فلا يتغير بها ما سُجِّل سابقاً."
      >
        <Form
          id={formId}
          form={form}
          onSubmit={async (v) => {
            const saved = editable(
              await update.mutateAsync(changedFields(opened, v)),
            );
            toast.success("تم حفظ السياسات");
            setOpened(saved);
            form.reset(saved);
          }}
          className="gap-6"
        >
          <fieldset disabled={!canEdit} className="grid gap-6">
            <FormField
              control={form.control}
              name="withdrawalPolicy"
              label="عند انسحاب طالب"
              render={({ field, a11y }) => (
                <RadioGroup
                  {...a11y}
                  value={field.value}
                  onValueChange={field.onChange}
                  className="grid gap-2"
                >
                  {WithdrawalPolicy.options.map((o) => (
                    <Choice
                      key={o}
                      id={`${formId}-w-${o}`}
                      value={o}
                      label={withdrawalPolicyLabels[o]}
                      help={withdrawalHelp[o]}
                    />
                  ))}
                </RadioGroup>
              )}
            />

            <FormField
              control={form.control}
              name="refundPolicy"
              label="المدفوع الزائد"
              render={({ field, a11y }) => (
                <RadioGroup
                  {...a11y}
                  value={field.value}
                  onValueChange={field.onChange}
                  className="grid gap-2"
                >
                  {RefundPolicy.options.map((o) => (
                    <Choice
                      key={o}
                      id={`${formId}-r-${o}`}
                      value={o}
                      label={refundPolicyLabels[o]}
                      help={refundHelp[o]}
                    />
                  ))}
                </RadioGroup>
              )}
            />

            <FormField
              control={form.control}
              name="discountGrantRoles"
              label="من يمنح الخصومات"
              hint="مع صلاحية تعديل الرسوم. غيرهم يرى الاقتراح ولا يطبقه."
              render={({ field }) => (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {roles.map((r) => {
                    const id = `${formId}-role-${r.key}`;
                    const checked = grantRoles.includes(r.key);
                    return (
                      <li
                        key={r.key}
                        className="flex items-center gap-3 rounded-lg border p-3"
                      >
                        <Checkbox
                          id={id}
                          checked={checked}
                          onCheckedChange={(c) =>
                            field.onChange(
                              c === true
                                ? [...grantRoles, r.key]
                                : grantRoles.filter((k) => k !== r.key),
                            )
                          }
                        />
                        <Label htmlFor={id}>{r.name}</Label>
                      </li>
                    );
                  })}
                </ul>
              )}
            />

            <FormField
              control={form.control}
              name="siblingOrderBy"
              label="ترتيب الأبناء لخصم الإخوة"
              render={({ field, a11y }) => (
                <RadioGroup
                  {...a11y}
                  value={field.value}
                  onValueChange={field.onChange}
                  className="grid gap-2"
                >
                  {SiblingOrderBy.options.map((o) => (
                    <Choice
                      key={o}
                      id={`${formId}-o-${o}`}
                      value={o}
                      label={siblingOrderByLabels[o]}
                      help={siblingOrderHelp[o]}
                    />
                  ))}
                </RadioGroup>
              )}
            />

            <FormField
              control={form.control}
              name="allowOpeningBalance"
              label="الرصيد السابق"
              render={({ field, a11y }) => (
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <Switch
                    {...a11y}
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-describedby={`${formId}-ob-help`}
                  />
                  <span
                    id={`${formId}-ob-help`}
                    className="text-small text-muted-foreground"
                  >
                    يسمح بتسجيل دين سابق على ولي الأمر من قبل النظام، ويُسدَّد أولاً
                    من أي دفعة.
                  </span>
                </div>
              )}
            />

            <FormField
              control={form.control}
              name="payrollDeductionForAll"
              label="الخصم من الراتب لكل أولياء الأمور"
              render={({ field, a11y }) => (
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <Switch
                    {...a11y}
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-describedby={`${formId}-payroll-help`}
                  />
                  <span
                    id={`${formId}-payroll-help`}
                    className="text-small text-muted-foreground"
                  >
                    بدونه تظهر طريقة «خصم من الراتب» عند استلام دفعة لأولياء
                    الأمور الذين على أبنائهم خصم «أبناء الموظفين» فقط.
                  </span>
                </div>
              )}
            />

            <FormField
              control={form.control}
              name="closingManagerPhone"
              label="رقم المدير لاستلام بيان الإقفال"
              hint="اختياري. إن كتبته فُتح واتساب على هذا الرقم عند إرسال بيان إقفال اليوم، وإلا اخترت الجهة بنفسك."
              render={({ field, a11y }) => (
                <PhoneInput
                  {...a11y}
                  ref={field.ref}
                  name={field.name}
                  className="sm:max-w-64"
                  placeholder="0501234567"
                  value={field.value ?? ""}
                  onChange={(e) =>
                    field.onChange(e.target.value.trim() === "" ? null : e.target.value)
                  }
                  onBlur={() => {
                    const v = field.value;
                    const e164 = v ? normalizePhone(v, countryCode) : null;
                    if (e164) field.onChange(e164);
                    field.onBlur();
                  }}
                />
              )}
            />
            {typeof form.getValues("closingManagerPhone") === "string" &&
              form.formState.errors.closingManagerPhone === undefined &&
              form.getValues("closingManagerPhone")?.startsWith("+") && (
                <p className="-mt-4 text-caption text-muted-foreground">
                  يُرسل إلى:{" "}
                  <bdi dir="ltr" className="tabular">
                    {formatPhoneDisplay(form.getValues("closingManagerPhone") ?? "")}
                  </bdi>
                </p>
              )}

            <dl className="grid gap-1">
              <dt className="text-body font-medium">آخر سعر مستعمل لبنكك</dt>
              <dd className="tabular">
                {policy.lastBankakRate ? (
                  <bdi dir="ltr">{policy.lastBankakRate}</bdi>
                ) : (
                  "لم تُستلم دفعة بنكك بعد"
                )}
              </dd>
              <dd className="text-small text-muted-foreground">
                كم جنيهاً سودانياً مقابل وحدة واحدة من عملة المدرسة. للعرض فقط:
                يتغيّر من نموذج استلام الدفعة، ويُقترح في دفعة بنكك التالية.
              </dd>
            </dl>

            <FormField
              control={form.control}
              name="defaultSchedule.mode"
              label="مواعيد الدفع الافتراضية"
              render={({ field, a11y }) => (
                <RadioGroup
                  {...a11y}
                  value={field.value}
                  onValueChange={field.onChange}
                  className="grid gap-2"
                >
                  {scheduleModes.map((m) => (
                    <Choice
                      key={m.value}
                      id={`${formId}-s-${m.value}`}
                      value={m.value}
                      label={m.label}
                      help={m.help}
                    />
                  ))}
                </RadioGroup>
              )}
            />
            {mode === "installments" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="defaultSchedule.count"
                  label="عدد الدفعات"
                  render={({ field, a11y }) => (
                    <Input
                      {...a11y}
                      type="number"
                      inputMode="numeric"
                      min={2}
                      max={12}
                      value={Number.isNaN(field.value) ? "" : field.value}
                      onChange={(e) => field.onChange(e.target.valueAsNumber)}
                      onBlur={field.onBlur}
                      className="sm:max-w-32"
                    />
                  )}
                />
                <FormField
                  control={form.control}
                  name="defaultSchedule.intervalMonths"
                  label="كل كم شهر"
                  render={({ field, a11y }) => (
                    <Input
                      {...a11y}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={6}
                      value={Number.isNaN(field.value) ? "" : field.value}
                      onChange={(e) => field.onChange(e.target.valueAsNumber)}
                      onBlur={field.onBlur}
                      className="sm:max-w-32"
                    />
                  )}
                />
              </div>
            )}
          </fieldset>
          <FormRootError />
          {canEdit && (
            <div className="flex justify-end">
              <SubmitButton schoolWide>حفظ السياسات</SubmitButton>
            </div>
          )}
        </Form>
      </PageSection>
    </FormProvider>
  );
}
