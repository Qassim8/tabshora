import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { Form, FormRootError } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { PhoneInput } from "@/components/ui/phone-input";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { usePermission } from "@/auth/usePermission";
import {
  useCurrencies,
  useCurrencyLocked,
  useSchoolSettings,
  useUpdateSchool,
} from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { normalizePhone } from "@/shared/phone";
import { CALLING_CODE_OPTIONS, TIMEZONE_OPTIONS } from "@/shared/regional";
import type { SchoolSettings } from "@/shared/schemas";
import { LogoField } from "../components/LogoField";
import { ReceiptHeaderPreview } from "../components/ReceiptHeaderPreview";
import {
  SchoolFormSchema,
  schoolFormDefaults,
  type SchoolFormOutput,
  type SchoolFormValues,
} from "../forms/schoolForm";

export default function SchoolSettingsPage() {
  const settings = useSchoolSettings();
  return (
    <PageContainer>
      <PageHeader
        title="بيانات المدرسة"
        description="اسم المدرسة وشعارها وبيانات التواصل. تظهر في رأس الإيصالات والتقارير."
      />
      <QueryState query={settings}>
        {(school) => <SchoolForm key={school.updatedAt} school={school} />}
      </QueryState>
    </PageContainer>
  );
}

function SchoolForm({ school }: { school: SchoolSettings }) {
  const canEdit = usePermission("update", "school_settings");
  const multiCurrency = useModule("multi_currency");
  const currencies = useCurrencies();
  const locked = useCurrencyLocked(canEdit);
  const update = useUpdateSchool();

  const form = useForm<SchoolFormValues, unknown, SchoolFormOutput>({
    resolver: zodResolver(SchoolFormSchema),
    defaultValues: schoolFormDefaults(school),
  });
  const values = useWatch({ control: form.control });
  const countryCode = values.defaultCountryCode ?? school.defaultCountryCode;

  // The currency list arrives after the form: keep the saved choice valid.
  useEffect(() => {
    if (!form.getValues("referenceCurrency"))
      form.setValue("referenceCurrency", school.referenceCurrency);
  }, [form, school.referenceCurrency]);

  const phoneTyped = (values.phone ?? "").trim();
  const previewPhone =
    phoneTyped === ""
      ? null
      : (normalizePhone(phoneTyped, countryCode) ?? phoneTyped);

  const currencyLabel = multiCurrency
    ? "العملة المرجعية للتقارير الموحدة"
    : "عملة المدرسة";
  const currencyLocked = locked.data === true;

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <Form
        form={form}
        className="min-w-0"
        onSubmit={async (v) => {
          await update.mutateAsync(v);
          toast.success("تم حفظ بيانات المدرسة");
        }}
      >
        {!canEdit && (
          <Notice tone="info" title="للعرض فقط">
            تعديل بيانات المدرسة لمالك المدرسة.
          </Notice>
        )}

        <PageSection title="هوية المدرسة">
          <FormField
            control={form.control}
            name="name"
            label="اسم المدرسة"
            required
            render={({ field, a11y }) => (
              <Input
                {...field}
                {...a11y}
                disabled={!canEdit}
                autoComplete="off"
              />
            )}
          />
          <FormField
            control={form.control}
            name="logoAttachmentId"
            label="الشعار"
            render={({ field, a11y }) => (
              <div id={a11y.id}>
                <LogoField
                  value={field.value}
                  onChange={(id) => field.onChange(id)}
                  disabled={!canEdit}
                />
              </div>
            )}
          />
        </PageSection>

        <PageSection title="التواصل والعنوان">
          <FormField
            control={form.control}
            name="address"
            label="العنوان"
            render={({ field, a11y }) => (
              <Input
                {...field}
                {...a11y}
                disabled={!canEdit}
                autoComplete="off"
              />
            )}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="phone"
              label="الهاتف"
              hint="يُحفظ بصيغة دولية تلقائياً."
              render={({ field, a11y }) => (
                <PhoneInput {...field} {...a11y} disabled={!canEdit} />
              )}
            />
            <FormField
              control={form.control}
              name="email"
              label="البريد الإلكتروني"
              render={({ field, a11y }) => (
                <Input
                  {...field}
                  {...a11y}
                  type="email"
                  dir="ltr"
                  className="text-end"
                  disabled={!canEdit}
                />
              )}
            />
          </div>
        </PageSection>

        <PageSection
          title="الإيصالات"
          description="اختيارية. تظهر في رأس الإيصال وتذييله."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="taxNumber"
              label="الرقم الضريبي"
              render={({ field, a11y }) => (
                <Input
                  {...field}
                  {...a11y}
                  dir="ltr"
                  className="text-end"
                  disabled={!canEdit}
                  autoComplete="off"
                />
              )}
            />
            <FormField
              control={form.control}
              name="commercialRegister"
              label="السجل التجاري"
              render={({ field, a11y }) => (
                <Input
                  {...field}
                  {...a11y}
                  dir="ltr"
                  className="text-end"
                  disabled={!canEdit}
                  autoComplete="off"
                />
              )}
            />
          </div>
          <FormField
            control={form.control}
            name="receiptFooter"
            label="نص أسفل الإيصال"
            hint="مثل: شكراً لثقتكم بنا، أو شروط الاسترداد."
            render={({ field, a11y }) => (
              <Textarea {...field} {...a11y} rows={2} disabled={!canEdit} />
            )}
          />
          <FormField
            control={form.control}
            name="receiptPaperSize"
            label="مقاس الإيصال الافتراضي"
            hint="يمكن تغييره عند كل طباعة."
            render={({ field, a11y }) => (
              <Select
                value={field.value}
                onValueChange={field.onChange}
                disabled={!canEdit}
              >
                <SelectTrigger {...a11y} className="w-full sm:w-72">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="a4">ورق A4</SelectItem>
                  <SelectItem value="thermal80">طابعة حرارية 80 مم</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </PageSection>

        <PageSection title="الإعدادات الإقليمية">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="timezone"
              label="المنطقة الزمنية"
              hint="منها يُحسب «اليوم» في الاستحقاق والتقارير."
              render={({ field, a11y }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={!canEdit}
                >
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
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
              hint="يُضاف إلى الأرقام المحلية التي تبدأ بصفر."
              render={({ field, a11y }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={!canEdit}
                >
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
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
          <FormField
            control={form.control}
            name="referenceCurrency"
            label={currencyLabel}
            hint={
              currencyLocked
                ? "لا تتغير بعد تسجيل أقساط أو سندات."
                : "تُختار مرة واحدة عند الإعداد، وتُقفل مع أول قسط أو سند."
            }
            render={({ field, a11y }) => (
              <Select
                value={field.value}
                onValueChange={field.onChange}
                disabled={!canEdit || currencyLocked}
              >
                <SelectTrigger {...a11y} className="w-full sm:w-72">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(currencies.data ?? [])
                    .filter(
                      (c) => c.isActive || c.code === school.referenceCurrency,
                    )
                    .map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.nameAr} ({c.code})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            )}
          />
        </PageSection>

        <FormRootError />
        {canEdit && (
          <div className="flex justify-end">
            <SubmitButton schoolWide>حفظ بيانات المدرسة</SubmitButton>
          </div>
        )}
      </Form>

      <aside className="grid min-w-0 content-start gap-3 xl:sticky xl:top-24">
        <h2 className="text-title font-semibold">معاينة رأس الإيصال</h2>
        <p className="text-small text-muted-foreground">
          تتغير أثناء الكتابة، بنفس تخطيط الطباعة.
        </p>
        <ReceiptHeaderPreview
          data={{
            name: values.name ?? "",
            logoAttachmentId: values.logoAttachmentId ?? null,
            address: values.address ?? null,
            phone: previewPhone,
            taxNumber: values.taxNumber ?? null,
            commercialRegister: values.commercialRegister ?? null,
            receiptFooter: values.receiptFooter ?? null,
          }}
        />
      </aside>
    </div>
  );
}
