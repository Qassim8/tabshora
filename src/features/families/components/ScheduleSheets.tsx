import { useMemo } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { TrashIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { useSaveSchedule } from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { formatDateAr } from "@/shared/dates";
import {
  addMonths,
  comingDates,
  datesFrom,
  rescheduleRemaining,
  scheduleLineLabel,
  suggestSchedule,
} from "@/shared/finance";
import { formatMoney, money } from "@/shared/money";
import {
  IsoDate,
  type FamilySchedule,
  type Id,
  type ScheduleLine,
} from "@/shared/schemas";

type SheetProps = {
  familyAccountId: Id;
  academicYearId: Id;
  data: FamilySchedule;
  onOpenChange: (open: boolean) => void;
};

const linesOf = (data: FamilySchedule): ScheduleLine[] =>
  data.schedule?.lines ?? [];

/* ---------- edit lines by hand ---------- */

const EditSchema = z.object({
  lines: z.array(
    z.object({
      dueDate: IsoDate.nullable().refine((v) => v !== null, "أدخل التاريخ"),
      amountMinor: z
        .int()
        .nullable()
        .refine((v) => v !== null && v > 0, "أدخل مبلغاً أكبر من صفر"),
      label: z.string().trim().min(1, "أدخل الاسم"),
    }),
  ),
});
type EditValues = z.input<typeof EditSchema>;

/** Edit the schedule lines; their sum never exceeds the year's net. */
export function EditScheduleSheet({
  familyAccountId,
  academicYearId,
  data,
  onOpenChange,
}: SheetProps) {
  const today = useToday();
  const save = useSaveSchedule();
  const initial = useMemo(() => {
    const current = linesOf(data);
    return current.length > 0
      ? current
      : suggestSchedule(
          Math.max(0, data.netMinor - data.paidMinor),
          "installments",
          5,
          1,
          addMonths(today, 1),
        );
  }, [data, today]);
  const form = useForm<EditValues>({
    resolver: zodResolver(EditSchema),
    defaultValues: { lines: initial },
  });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "lines",
  });
  const lines = useWatch({ control: form.control, name: "lines" }) ?? [];
  const total = lines.reduce((s, l) => s + (l.amountMinor ?? 0), 0);
  const over = total > data.netMinor;
  const cur = data.currency;

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      size="lg"
      title={data.schedule ? "تعديل جدول الدفعات" : "إنشاء جدول دفعات"}
      description={`صافي رسوم الأسرة لهذا العام: ${formatMoney(money(data.netMinor, data.currency))}`}
      form={form}
      submitLabel="حفظ الجدول"
      onSubmit={async (v) => {
        if (over) throw new Error("مجموع الدفعات يتجاوز صافي رسوم الأسرة");
        await save.mutateAsync({
          familyAccountId,
          academicYearId,
          currency: cur,
          lines: v.lines.map((l) => ({
            dueDate: l.dueDate ?? today,
            amountMinor: l.amountMinor ?? 0,
            label: l.label,
          })),
        });
        toast.success("تم حفظ الجدول");
        onOpenChange(false);
      }}
    >
      <p className="text-small text-muted-foreground">
        الجدول تراكمي: المتأخر = ما استحق حتى اليوم مطروحاً منه ما دُفع حتى اليوم.
        ما لا يغطيه الجدول يظهر «غير مجدول».
      </p>
      <ul className="grid gap-3">
        {fields.map((f, i) => (
          <li
            key={f.id}
            className="grid min-w-0 grid-cols-1 gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start"
          >
            <FormField
              control={form.control}
              name={`lines.${i}.label`}
              label="الاسم"
              render={({ field, a11y }) => <Input {...field} {...a11y} />}
            />
            <FormField
              control={form.control}
              name={`lines.${i}.dueDate`}
              label="تاريخ الاستحقاق"
              render={({ field, a11y }) => (
                <DateInput
                  {...a11y}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  showReadable={false}
                />
              )}
            />
            <FormField
              control={form.control}
              name={`lines.${i}.amountMinor`}
              label="المبلغ"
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
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="sm:mt-7"
              aria-label={`حذف ${lines[i]?.label ?? "الدفعة"}`}
              onClick={() => remove(i)}
            >
              <TrashIcon />
            </Button>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        onClick={() =>
          append({
            dueDate: addMonths(lines.at(-1)?.dueDate ?? today, 1),
            amountMinor: Math.max(0, data.netMinor - total) || null,
            label: scheduleLineLabel(fields.length + 1),
          })
        }
      >
        <PlusIcon />
        إضافة دفعة
      </Button>
      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-small sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">صافي العام</dt>
          <dd>
            <MoneyText value={money(data.netMinor, cur)} />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">مجموع الدفعات</dt>
          <dd className={over ? "font-medium text-destructive" : undefined}>
            <MoneyText value={money(total, cur)} />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">غير مجدول</dt>
          <dd>
            <MoneyText value={money(Math.max(0, data.netMinor - total), cur)} />
          </dd>
        </div>
      </dl>
      {over && (
        <Notice tone="danger">
          مجموع الدفعات يتجاوز صافي رسوم الأسرة؛ خفّض المبالغ أو احذف دفعة.
        </Notice>
      )}
      {fields.length === 0 && data.schedule && (
        <Notice tone="warning">
          الحفظ بلا دفعات يحذف الجدول: يبقى على الأسرة متبقٍ فقط ولا يُحسب متأخر.
        </Notice>
      )}
    </FormSheet>
  );
}

/* ---------- spread the rest over N payments ---------- */

const RedistributeSchema = z.object({
  count: z.int().min(1, "دفعة واحدة على الأقل").max(12, "12 دفعة على الأكثر"),
  start: IsoDate.nullable().refine((v) => v !== null, "أدخل تاريخ أول دفعة"),
  intervalMonths: z.int().min(1).max(6),
});
type RedistributeValues = z.input<typeof RedistributeSchema>;

/**
 * "إعادة توزيع المتبقي على N دفعات": what was paid keeps its lines, the
 * remaining is split equally (the remainder on the last line).
 */
export function RedistributeSheet({
  familyAccountId,
  academicYearId,
  data,
  onOpenChange,
}: SheetProps) {
  const today = useToday();
  const save = useSaveSchedule();
  const current = linesOf(data);
  const coming = comingDates(current, data.netMinor, data.paidMinor, today);
  const form = useForm<RedistributeValues>({
    resolver: zodResolver(RedistributeSchema),
    defaultValues: {
      count: Math.max(1, Math.min(12, coming.length)),
      start: coming[0] ?? addMonths(today, 1),
      intervalMonths: 1,
    },
  });
  const [count, start, intervalMonths] = useWatch({
    control: form.control,
    name: ["count", "start", "intervalMonths"],
  });
  const valid =
    Number.isInteger(count) && count >= 1 && count <= 12 && start !== null;
  const preview = valid
    ? rescheduleRemaining(
        current,
        data.netMinor,
        data.paidMinor,
        datesFrom(start, count, intervalMonths || 1),
      )
    : [];
  const cur = data.currency;

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      size="md"
      title="إعادة توزيع المتبقي"
      form={form}
      submitLabel="حفظ الجدول الجديد"
      onSubmit={async () => {
        if (preview.length === 0) throw new Error("لا متبقٍ لتوزيعه");
        await save.mutateAsync({
          familyAccountId,
          academicYearId,
          currency: cur,
          lines: preview,
        });
        toast.success("تم توزيع المتبقي على الجدول");
        onOpenChange(false);
      }}
    >
      <p className="text-small text-muted-foreground">
        المتبقي{" "}
        <MoneyText
          value={money(Math.max(0, data.netMinor - data.paidMinor), cur)}
        />{" "}
        يُقسَّم بالتساوي، والكسر على آخر دفعة. ما دُفع يبقى على دفعاته.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="count"
          label="عدد الدفعات"
          required
          render={({ field, a11y }) => (
            <Input
              {...a11y}
              type="number"
              inputMode="numeric"
              min={1}
              max={12}
              value={Number.isNaN(field.value) ? "" : field.value}
              onChange={(e) => field.onChange(e.target.valueAsNumber)}
              onBlur={field.onBlur}
            />
          )}
        />
        <FormField
          control={form.control}
          name="intervalMonths"
          label="كل (شهر)"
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
            />
          )}
        />
      </div>
      <FormField
        control={form.control}
        name="start"
        label="تاريخ أول دفعة جديدة"
        required
        render={({ field, a11y }) => (
          <DateInput
            {...a11y}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
          />
        )}
      />
      {preview.length > 0 && (
        <section aria-label="معاينة الجدول" className="grid gap-2">
          <h3 className="text-small font-medium">معاينة</h3>
          <ul className="grid gap-1 rounded-lg border p-3 text-small">
            {preview.map((l, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span>
                  {l.label}
                  <span className="ms-2 text-muted-foreground">
                    {formatDateAr(l.dueDate)}
                  </span>
                </span>
                <MoneyText value={money(l.amountMinor, cur)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </FormSheet>
  );
}
