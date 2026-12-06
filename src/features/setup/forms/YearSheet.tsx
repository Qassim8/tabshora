import { useMemo } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { PlusIcon, SplitIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import {
  useAcademicYears,
  useCreateYear,
  useTerms,
  useUpdateYear,
} from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import {
  suggestYear,
  suggestYearName,
  yearInputSchema,
  type YearFormValues,
} from "@/shared/academicSetup";
import { addDays } from "@/shared/dates";
import type { AcademicYear, IsoDate } from "@/shared/schemas";

type Props = {
  /** null = a new year. */
  year: AcademicYear | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const midpoint = (a: IsoDate, b: IsoDate): IsoDate => {
  const ms =
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
  return addDays(a, Math.floor(ms / 2));
};

export function YearSheet({ year, open, onOpenChange }: Props) {
  const years = useAcademicYears();
  const terms = useTerms();
  const today = useToday();
  const create = useCreateYear();
  const update = useUpdateYear();
  const others = useMemo(
    () => (years.data ?? []).filter((y) => y.id !== year?.id),
    [years.data, year?.id],
  );

  const defaults = useMemo<YearFormValues>(() => {
    if (year)
      return {
        name: year.name,
        startDate: year.startDate,
        endDate: year.endDate,
        terms: (terms.data ?? [])
          .filter((t) => t.academicYearId === year.id)
          .map(({ name, startDate, endDate }) => ({
            name,
            startDate,
            endDate,
          })),
      };
    return { ...suggestYear(years.data ?? [], today), terms: [] };
    // Fixed when the sheet opens: later refetches must not overwrite typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const form = useForm<YearFormValues>({
    resolver: zodResolver(yearInputSchema(others)),
    defaultValues: defaults,
  });
  const { fields, append, remove, replace } = useFieldArray({
    control: form.control,
    name: "terms",
  });
  const [start, end] = useWatch({
    control: form.control,
    name: ["startDate", "endDate"],
  });
  const validRange = start < end;

  /** Keep the suggested name in step with the dates until the user edits it. */
  const syncName = (nextStart: IsoDate, nextEnd: IsoDate) => {
    const current = form.getValues("name");
    if (
      current === "" ||
      current ===
        suggestYearName(form.getValues("startDate"), form.getValues("endDate"))
    )
      form.setValue("name", suggestYearName(nextStart, nextEnd), {
        shouldDirty: true,
      });
  };

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={year ? `تعديل العام ${year.name}` : "عام دراسي جديد"}
      description="الاسم والتاريخان، وفترات الدراسة (الفصول) اختيارية."
      size="lg"
      schoolWide
      form={form}
      onSubmit={async (v) => {
        if (year) await update.mutateAsync({ id: year.id, input: v });
        else await create.mutateAsync(v);
        toast.success(year ? "تم حفظ العام الدراسي" : "تم إنشاء العام الدراسي");
        onOpenChange(false);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="startDate"
          label="بداية العام"
          required
          render={({ field, a11y }) => (
            <DateInput
              {...a11y}
              name={field.name}
              value={field.value || null}
              onChange={(v) => {
                if (v) syncName(v, form.getValues("endDate"));
                field.onChange(v ?? "");
              }}
            />
          )}
        />
        <FormField
          control={form.control}
          name="endDate"
          label="نهاية العام"
          required
          render={({ field, a11y }) => (
            <DateInput
              {...a11y}
              name={field.name}
              value={field.value || null}
              min={start || undefined}
              onChange={(v) => {
                if (v) syncName(form.getValues("startDate"), v);
                field.onChange(v ?? "");
              }}
            />
          )}
        />
      </div>
      <FormField
        control={form.control}
        name="name"
        label="اسم العام"
        required
        hint="يُقترح من التاريخين، وتستطيع تغييره."
        render={({ field, a11y }) => (
          <Input {...field} {...a11y} autoComplete="off" />
        )}
      />

      <fieldset className="grid gap-3">
        <legend className="mb-1 flex flex-wrap items-center gap-x-3 text-small font-medium">
          الفترات الدراسية (اختيارية)
          <span className="tabular text-muted-foreground">{fields.length}</span>
        </legend>
        {fields.length === 0 && (
          <p className="text-small text-muted-foreground">
            لا فترات بعد. يمكنك تقسيم العام إلى فصلين بضغطة، أو إضافة فترات
            بنفسك.
          </p>
        )}
        <ol className="grid gap-3">
          {fields.map((item, i) => (
            <li
              key={item.id}
              className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-[1.2fr_1fr_1fr_auto] sm:items-start"
            >
              <FormField
                control={form.control}
                name={`terms.${i}.name`}
                label="اسم الفترة"
                required
                render={({ field, a11y }) => (
                  <Input {...field} {...a11y} autoComplete="off" />
                )}
              />
              <FormField
                control={form.control}
                name={`terms.${i}.startDate`}
                label="من"
                required
                render={({ field, a11y }) => (
                  <DateInput
                    {...a11y}
                    name={field.name}
                    value={field.value || null}
                    showReadable={false}
                    onChange={(v) => field.onChange(v ?? "")}
                  />
                )}
              />
              <FormField
                control={form.control}
                name={`terms.${i}.endDate`}
                label="إلى"
                required
                render={({ field, a11y }) => (
                  <DateInput
                    {...a11y}
                    name={field.name}
                    value={field.value || null}
                    showReadable={false}
                    onChange={(v) => field.onChange(v ?? "")}
                  />
                )}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="sm:mt-7"
                aria-label={`حذف الفترة ${i + 1}`}
                onClick={() => remove(i)}
              >
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              append({
                name: `الفترة ${fields.length + 1}`,
                startDate: "",
                endDate: "",
              })
            }
          >
            <PlusIcon />
            إضافة فترة
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!validRange}
            onClick={() => {
              const mid = midpoint(start, end);
              replace([
                {
                  name: "الفصل الدراسي الأول",
                  startDate: start,
                  endDate: mid,
                },
                {
                  name: "الفصل الدراسي الثاني",
                  startDate: addDays(mid, 1),
                  endDate: end,
                },
              ]);
            }}
          >
            <SplitIcon />
            تقسيم إلى فصلين
          </Button>
        </div>
      </fieldset>
    </FormSheet>
  );
}
