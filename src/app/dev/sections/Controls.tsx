import { useState } from "react";
import {
  DownloadIcon,
  PencilIcon,
  PlusIcon,
  PrinterIcon,
  Trash2Icon,
} from "lucide-react";
import { useGuardianSearch } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useToday } from "@/hooks/useToday";
import { formatDateAr } from "@/shared/dates";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Field } from "@/components/ui/form-field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { WriteButton } from "@/components/ui/write-button";
import { demoCurrencies, localOptions } from "../fixtures";
import { ShowcaseSection, Specimen, SpecimenGrid } from "../Specimen";

const variants = [
  "primary",
  "secondary",
  "outline",
  "ghost",
  "destructive",
  "link",
] as const;

export function Buttons() {
  return (
    <ShowcaseSection
      id="buttons"
      title="الأزرار"
      description="حالة التحميل تعطّل النقر وتعرض مؤشراً. زر الكتابة يُعطَّل تلقائياً في العام المؤرشف مع تلميح بالسبب."
    >
      <SpecimenGrid cols={2}>
        <Specimen label="الأنواع">
          {variants.map((v) => (
            <Button key={v} variant={v}>
              {v === "destructive" ? "إلغاء السند" : "حفظ التغييرات"}
            </Button>
          ))}
        </Specimen>
        <Specimen label="المقاسات sm / md / lg">
          <Button size="sm">صغير</Button>
          <Button size="md">متوسط</Button>
          <Button size="lg">كبير</Button>
        </Specimen>
        <Specimen label="مع أيقونة">
          <Button>
            <PlusIcon />
            إضافة طالب
          </Button>
          <Button variant="outline">
            <DownloadIcon />
            تصدير
          </Button>
        </Specimen>
        <Specimen label="تحميل (لا يقبل النقر)">
          <Button loading>جارٍ الحفظ</Button>
          <Button variant="outline" loading>
            تصدير
          </Button>
        </Specimen>
        <Specimen label="معطّل">
          <Button disabled>حفظ</Button>
          <Button variant="outline" disabled>
            تصدير
          </Button>
        </Specimen>
        <Specimen label="معطّل مع سبب (مرّر المؤشر أو انتقل بـ Tab)">
          <DisabledReason reason="لا يمكن تعديل سند معتمد؛ ألغِه وأنشئ سنداً جديداً">
            <Button disabled>
              <PencilIcon />
              تعديل
            </Button>
          </DisabledReason>
          <WriteButton variant="outline">
            <PlusIcon />
            زر كتابة حسب العام المحدد
          </WriteButton>
        </Specimen>
        <Specimen label="IconButton (اسم إلزامي يظهر تلميحاً)">
          <IconButton label="طباعة" icon={<PrinterIcon />} />
          <IconButton label="تعديل" variant="outline" icon={<PencilIcon />} />
          <IconButton
            label="حذف المرفق"
            variant="ghost"
            size="icon-sm"
            icon={<Trash2Icon />}
          />
          <IconButton label="معطّل" icon={<PencilIcon />} disabled />
        </Specimen>
      </SpecimenGrid>
    </ShowcaseSection>
  );
}

export function Inputs() {
  const today = useToday();
  const [amount, setAmount] = useState<number | null>(150_000);
  const [amountKwd, setAmountKwd] = useState<number | null>(null);
  const [amountJpy, setAmountJpy] = useState<number | null>(5000);
  const [date, setDate] = useState<string | null>(today);
  const [grade, setGrade] = useState<string | null>("3");
  const [guardianId, setGuardianId] = useState<string | null>(null);
  const [guardianQuery, setGuardianQuery] = useState("");
  const guardians = useGuardianSearch(useDebouncedValue(guardianQuery, 250));

  return (
    <ShowcaseSection
      id="inputs"
      title="الحقول"
      description="كل حقل داخل Field: عنوان، علامة الإلزامي، تلميح، ورسالة خطأ مربوطة بـ aria-describedby."
    >
      <SpecimenGrid>
        <Specimen label="Input: عادي / خطأ / معطّل" className="[&>div]:grid">
          <Field label="اسم الطالب" required hint="كما في شهادة الميلاد">
            {(a) => <Input {...a} placeholder="الاسم الرباعي" />}
          </Field>
          <Field label="رقم الهوية" required error="رقم الهوية 10 أرقام">
            {(a) => (
              <Input
                {...a}
                defaultValue="12345"
                dir="ltr"
                className="text-end"
              />
            )}
          </Field>
          <Field label="رقم الطالب">
            {(a) => <Input {...a} value="ST-2026-0042" disabled readOnly />}
          </Field>
        </Specimen>

        <Specimen label="Textarea / Select" className="[&>div]:grid">
          <Field label="ملاحظات" hint="تظهر في ملف الطالب">
            {(a) => <Textarea {...a} placeholder="اكتب ملاحظة" rows={3} />}
          </Field>
          <Field label="طريقة الدفع" required>
            {(a) => (
              <Select defaultValue="cash">
                <SelectTrigger {...a} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">نقداً</SelectItem>
                  <SelectItem value="bank_transfer">تحويل بنكي</SelectItem>
                  <SelectItem value="card" disabled hint="غير مفعّل">
                    بطاقة
                  </SelectItem>
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label="معطّل">
            {(a) => (
              <Select disabled>
                <SelectTrigger {...a} className="w-full">
                  <SelectValue placeholder="اختر" />
                </SelectTrigger>
                <SelectContent />
              </Select>
            )}
          </Field>
        </Specimen>

        <Specimen label="Checkbox / Radio / Switch" className="[&>div]:grid">
          <div className="grid gap-3">
            <Label className="font-normal">
              <Checkbox defaultChecked />
              إرسال إشعار لولي الأمر
            </Label>
            <Label className="font-normal">
              <Checkbox disabled />
              معطّل
            </Label>
          </div>
          <RadioGroup
            defaultValue="male"
            aria-label="الجنس"
            className="flex gap-6"
          >
            <Label className="font-normal">
              <RadioGroupItem value="male" />
              ذكر
            </Label>
            <Label className="font-normal">
              <RadioGroupItem value="female" />
              أنثى
            </Label>
          </RadioGroup>
          <Label className="font-normal">
            <Switch defaultChecked />
            الفرع يستقبل تسجيلات جديدة
          </Label>
        </Specimen>

        <Specimen label="MoneyInput: ريال (منزلتان)" className="[&>div]:grid">
          <Field
            label="المبلغ"
            required
            hint="جرّب كتابة منزلة ثالثة أو أرقام عربية"
          >
            {(a) => (
              <MoneyInput
                {...a}
                currency={demoCurrencies.two}
                value={amount}
                onChange={setAmount}
              />
            )}
          </Field>
          <p className="tabular text-caption text-muted-foreground">
            amountMinor = {amount === null ? "null" : amount}
          </p>
        </Specimen>

        <Specimen
          label="MoneyInput: دينار (3) / ين (0) / خطأ"
          className="[&>div]:grid"
        >
          <Field label="بالدينار الكويتي">
            {(a) => (
              <MoneyInput
                {...a}
                currency={demoCurrencies.three}
                value={amountKwd}
                onChange={setAmountKwd}
                placeholder="0.000"
              />
            )}
          </Field>
          <Field label="بالين" error="المبلغ أكبر من المتبقي على القسط">
            {(a) => (
              <MoneyInput
                {...a}
                currency={demoCurrencies.zero}
                value={amountJpy}
                onChange={setAmountJpy}
              />
            )}
          </Field>
        </Specimen>

        <Specimen
          label="DateInput (min/max نصوص YYYY-MM-DD)"
          className="[&>div]:grid"
        >
          <Field
            label="تاريخ الدفع"
            required
            hint={`لا يتجاوز اليوم، ${formatDateAr(today)}`}
          >
            {(a) => (
              <DateInput {...a} value={date} onChange={setDate} max={today} />
            )}
          </Field>
          <Field label="معطّل">
            {(a) => (
              <DateInput
                {...a}
                value={today}
                onChange={() => undefined}
                disabled
              />
            )}
          </Field>
        </Specimen>

        <Specimen label="Combobox: بحث محلي" className="[&>div]:grid">
          <Field label="الصف">
            {(a) => (
              <Combobox
                {...a}
                value={grade}
                onChange={(v) => setGrade(v)}
                options={localOptions}
                clearable
                placeholder="اختر الصف"
              />
            )}
          </Field>
          <Field label="معطّل">
            {(a) => (
              <Combobox
                {...a}
                value={null}
                onChange={() => undefined}
                options={[]}
                disabled
              />
            )}
          </Field>
        </Specimen>

        <Specimen
          label="Combobox: بحث عبر الخدمات (أولياء الأمور)"
          className="[&>div]:grid"
        >
          <Field
            label="ولي الأمر"
            hint="اكتب حرفين على الأقل من الاسم أو الهاتف"
          >
            {(a) => (
              <Combobox
                {...a}
                value={guardianId}
                onChange={(v) => setGuardianId(v)}
                onSearchChange={setGuardianQuery}
                options={(guardians.data ?? []).map((g) => ({
                  value: g.id,
                  label: g.fullName,
                  description: g.phone,
                }))}
                loading={guardians.isFetching}
                error={guardians.isError ? "تعذّر البحث" : null}
                onRetry={() => void guardians.refetch()}
                emptyText={
                  guardianQuery.trim().length < 2
                    ? "اكتب حرفين على الأقل"
                    : "لا يوجد ولي أمر مطابق"
                }
                placeholder="ابحث عن ولي أمر"
                clearable
              />
            )}
          </Field>
          <Field label="حالة خطأ">
            {(a) => (
              <Combobox
                {...a}
                value={null}
                onChange={() => undefined}
                onSearchChange={() => undefined}
                options={[]}
                error="تعذّر الاتصال بالخادم"
                onRetry={() => undefined}
              />
            )}
          </Field>
        </Specimen>
      </SpecimenGrid>
    </ShowcaseSection>
  );
}
