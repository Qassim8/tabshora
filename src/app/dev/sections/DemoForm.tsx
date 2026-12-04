import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useGuardianSearch } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useToday } from "@/hooks/useToday";
import { formatMoney } from "@/shared/money";
import { formatDateAr } from "@/shared/dates";
import { paymentMethodLabels } from "@/shared/labels";
import { IsoDate, PaymentMethod } from "@/shared/schemas";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Form, FormRootError } from "@/components/ui/form";
import { FormField } from "@/components/ui/form-field";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { Textarea } from "@/components/ui/textarea";
import { demoCurrencies } from "../fixtures";
import { ShowcaseSection } from "../Specimen";

const currency = demoCurrencies.two;

const makeSchema = (today: IsoDate) =>
  z.object({
    guardianId: z
      .string()
      .nullable()
      .refine((v) => v !== null, "اختر ولي الأمر"),
    receivedOn: IsoDate.nullable()
      .refine((v) => v !== null, "اختر تاريخ الدفع")
      .refine((v) => v === null || v <= today, "لا يمكن أن يكون بعد اليوم"),
    amountMinor: z
      .int()
      .nullable()
      .refine((v) => v !== null && v > 0, "اكتب مبلغاً أكبر من صفر"),
    method: PaymentMethod,
    notes: z.string().max(200, "200 حرف على الأكثر"),
    rejectOnServer: z.boolean(),
  });
type DemoSchema = ReturnType<typeof makeSchema>;
type DemoInput = z.input<DemoSchema>;
type DemoValues = z.output<DemoSchema>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** RHF + Zod + MoneyInput + DateInput + Combobox, end to end. */
export function DemoForm() {
  const today = useToday();
  const schema = useMemo(() => makeSchema(today), [today]);
  const [query, setQuery] = useState("");
  const guardians = useGuardianSearch(useDebouncedValue(query, 250));
  const [submissions, setSubmissions] = useState(0);

  const form = useForm<DemoInput, unknown, DemoValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      guardianId: null,
      receivedOn: today,
      amountMinor: null,
      method: "cash",
      notes: "",
      rejectOnServer: false,
    },
  });

  const onSubmit = async (values: DemoValues) => {
    setSubmissions((n) => n + 1);
    await wait(1200);
    if (values.rejectOnServer)
      throw new Error(
        "رفض الخادم السند: المبلغ يتجاوز المتبقي على أقساط الطالب.",
      );
    toast.success("سُجّلت الدفعة", {
      description: `${formatMoney({ amountMinor: values.amountMinor ?? 0, currency })}، ${formatDateAr(values.receivedOn)}`,
    });
    form.reset();
  };

  return (
    <ShowcaseSection
      id="form"
      title="نموذج كامل"
      description="تسجيل دفعة تجريبي: التحقق بـ Zod، المبلغ يُحفظ بالوحدة الصغرى، والنقر المتكرر على الحفظ يُتجاهل أثناء الإرسال. عدّل حقلاً ثم بدّل الفرع أو العام لترى تنبيه التعديلات غير المحفوظة."
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,40rem)_1fr]">
        <Form
          form={form}
          onSubmit={onSubmit}
          className="rounded-xl border bg-card p-5 sm:p-6"
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="guardianId"
              label="ولي الأمر"
              required
              hint="ابحث بالاسم أو الهاتف"
              className="sm:col-span-2"
              render={({ field, a11y }) => (
                <Combobox
                  {...a11y}
                  value={field.value}
                  onChange={(v) => field.onChange(v)}
                  onBlur={field.onBlur}
                  onSearchChange={setQuery}
                  options={(guardians.data ?? []).map((g) => ({
                    value: g.id,
                    label: g.fullName,
                    description: g.phone,
                  }))}
                  loading={guardians.isFetching}
                  error={guardians.isError ? "تعذّر البحث" : null}
                  emptyText={
                    query.trim().length < 2
                      ? "اكتب حرفين على الأقل"
                      : "لا يوجد ولي أمر مطابق"
                  }
                  placeholder="اختر ولي الأمر"
                  clearable
                />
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
                  ref={field.ref}
                />
              )}
            />
            <FormField
              control={form.control}
              name="receivedOn"
              label="تاريخ الدفع"
              required
              render={({ field, a11y }) => (
                <DateInput
                  {...a11y}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  max={today}
                />
              )}
            />
            <FormField
              control={form.control}
              name="method"
              label="طريقة الدفع"
              required
              render={({ field, a11y }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PaymentMethod.options.map((m) => (
                      <SelectItem key={m} value={m}>
                        {paymentMethodLabels[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FormField
              control={form.control}
              name="notes"
              label="ملاحظات"
              hint="اختياري، 200 حرف على الأكثر"
              className="sm:col-span-2"
              render={({ field, a11y }) => (
                <Textarea {...field} {...a11y} rows={3} />
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="rejectOnServer"
            label="محاكاة"
            render={({ field }) => (
              <Label className="font-normal">
                <Checkbox
                  checked={field.value}
                  onCheckedChange={(v) => field.onChange(v === true)}
                />
                اجعل الخادم يرفض الحفظ (لعرض خطأ النموذج)
              </Label>
            )}
          />

          <FormRootError />

          <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              onClick={() => form.reset()}
              disabled={form.formState.isSubmitting}
            >
              تفريغ
            </Button>
            <SubmitButton>تسجيل الدفعة</SubmitButton>
          </div>
        </Form>

        <aside className="grid content-start gap-2 rounded-xl border border-dashed p-5 text-small">
          <h3 className="font-semibold">ما يحدث عند الحفظ</h3>
          <ul className="grid list-disc gap-1 ps-5 text-muted-foreground">
            <li>
              Zod يتحقق من الحقول، والأخطاء تظهر تحت كل حقل ويُقرأ بقارئ الشاشة.
            </li>
            <li>
              زر الحفظ يدخل حالة التحميل، والنقر المتكرر لا يرسل مرة ثانية.
            </li>
            <li>رفض الخادم يظهر فوق الأزرار، والحقول تبقى كما هي.</li>
            <li>في عام مؤرشف يُعطَّل زر الحفظ مع السبب.</li>
          </ul>
          <p className="tabular text-caption text-muted-foreground">
            مرات الإرسال الفعلية: {submissions}
          </p>
        </aside>
      </div>
    </ShowcaseSection>
  );
}
