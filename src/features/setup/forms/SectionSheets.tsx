import { useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { z } from "zod";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useAcademicYears,
  useAddSections,
  useCopySections,
  useCreateSection,
  useStructure,
  useUpdateSection,
} from "@/hooks/queries";
import { genderPolicyLabels, sectionGenderLabels } from "@/shared/labels";
import { nextSectionNames } from "@/shared/academicSetup";
import { sectionGendersFor } from "@/shared/placement";
import type {
  Branch,
  Id,
  SectionGender,
  SectionListItem,
} from "@/shared/schemas";

/** Digits typed in Arabic-Indic form are accepted. */
const toLatinDigits = (v: string) =>
  v
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

/** Empty = no limit; otherwise a whole number from 1 to 500. */
const capacityText = z
  .string()
  .trim()
  .transform(toLatinDigits)
  .refine((v) => v === "" || /^\d+$/.test(v), "السعة رقم صحيح")
  .refine(
    (v) => v === "" || (Number(v) >= 1 && Number(v) <= 500),
    "السعة من 1 إلى 500",
  )
  .transform((v) => (v === "" ? null : Number(v)));

const gender = z.enum(["mixed", "boys", "girls"]);

const SectionForm = z.object({
  gradeId: z.string().min(1, "اختر الصف"),
  name: z.string().trim().min(1, "اسم الشعبة مطلوب").max(40, "الاسم طويل"),
  capacity: capacityText,
  gender,
  room: z
    .string()
    .trim()
    .max(40, "الاسم طويل")
    .transform((v) => (v === "" ? null : v)),
});
type SectionFormValues = z.input<typeof SectionForm>;
type SectionFormOutput = z.output<typeof SectionForm>;

type Context = { branch: Branch; academicYearId: Id };

function GenderSelect({
  value,
  onChange,
  branch,
  a11y,
}: {
  value: SectionGender;
  onChange: (v: SectionGender) => void;
  branch: Branch;
  a11y: Record<string, unknown>;
}) {
  const options = sectionGendersFor(branch.genderPolicy);
  return (
    <Select value={value} onValueChange={(v) => onChange(v as SectionGender)}>
      <SelectTrigger {...a11y} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {sectionGenderLabels[o]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function GradeSelect({
  value,
  onChange,
  disabled,
  a11y,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  a11y: Record<string, unknown>;
}) {
  const structure = useStructure();
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger {...a11y} className="w-full">
        <SelectValue placeholder="اختر الصف" />
      </SelectTrigger>
      <SelectContent>
        {(structure.data ?? []).map((stage) =>
          stage.grades.map((g) => (
            <SelectItem key={g.id} value={g.id}>
              {g.name} · {stage.name}
            </SelectItem>
          )),
        )}
      </SelectContent>
    </Select>
  );
}

const defaultGender = (branch: Branch): SectionGender =>
  sectionGendersFor(branch.genderPolicy)[0] ?? "mixed";

type SectionSheetProps = Context & {
  /** null = a new section. */
  section: SectionListItem | null;
  /** Sections already in this branch and year (for the suggested name). */
  siblings: readonly SectionListItem[];
  /** Pre-selected grade when adding from a grade's group. */
  gradeId?: Id;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function SectionSheet({
  branch,
  academicYearId,
  section,
  siblings,
  gradeId,
  open,
  onOpenChange,
}: SectionSheetProps) {
  const create = useCreateSection();
  const update = useUpdateSection();

  const defaults = useMemo<SectionFormValues>(() => {
    if (section)
      return {
        gradeId: section.gradeId,
        name: section.name,
        capacity: section.capacity === null ? "" : String(section.capacity),
        gender: section.gender,
        room: section.room ?? "",
      };
    const g = gradeId ?? "";
    const taken = siblings.filter((s) => s.gradeId === g).map((s) => s.name);
    return {
      gradeId: g,
      name: g ? (nextSectionNames(taken, 1)[0] ?? "") : "",
      capacity: "",
      gender: defaultGender(branch),
      room: "",
    };
    // Fixed when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const form = useForm<SectionFormValues, unknown, SectionFormOutput>({
    resolver: zodResolver(SectionForm),
    defaultValues: defaults,
  });
  const capacity = useWatch({ control: form.control, name: "capacity" });
  const typed = Number(toLatinDigits(String(capacity).trim()));
  const overfull =
    section !== null &&
    String(capacity).trim() !== "" &&
    Number.isFinite(typed) &&
    typed > 0 &&
    typed < section.activeCount;

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={section ? `تعديل الشعبة ${section.name}` : "شعبة جديدة"}
      description={`${branch.name} · ${genderPolicyLabels[branch.genderPolicy]}`}
      form={form}
      needsBranch={!section}
      onSubmit={async (v) => {
        if (section)
          await update.mutateAsync({
            id: section.id,
            input: {
              name: v.name,
              capacity: v.capacity,
              gender: v.gender,
              room: v.room,
            },
          });
        else
          await create.mutateAsync({
            branchId: branch.id,
            academicYearId,
            gradeId: v.gradeId,
            name: v.name,
            capacity: v.capacity,
            gender: v.gender,
            room: v.room,
          });
        toast.success(section ? "تم حفظ الشعبة" : "تمت إضافة الشعبة");
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="gradeId"
        label="الصف"
        required
        hint={section ? "الصف لا يتغير بعد إنشاء الشعبة." : undefined}
        render={({ field, a11y }) => (
          <GradeSelect
            value={field.value}
            onChange={(v) => {
              field.onChange(v);
              if (!section) {
                const taken = siblings
                  .filter((s) => s.gradeId === v)
                  .map((s) => s.name);
                form.setValue("name", nextSectionNames(taken, 1)[0] ?? "");
              }
            }}
            disabled={section !== null}
            a11y={a11y}
          />
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="name"
          label="اسم الشعبة"
          required
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={form.control}
          name="gender"
          label="الجنس"
          required
          render={({ field, a11y }) => (
            <GenderSelect
              value={field.value}
              onChange={field.onChange}
              branch={branch}
              a11y={a11y}
            />
          )}
        />
        <FormField
          control={form.control}
          name="capacity"
          label="السعة"
          hint="اتركها فارغة إن لم يكن للشعبة حد."
          render={({ field, a11y }) => (
            <Input
              {...field}
              {...a11y}
              inputMode="numeric"
              dir="ltr"
              className="text-start"
              autoComplete="off"
            />
          )}
        />
        <FormField
          control={form.control}
          name="room"
          label="القاعة"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
      </div>
      {overfull && section && (
        <Notice tone="warning" title="السعة أقل من العدد الحالي">
          في الشعبة <span className="tabular">{section.activeCount}</span> طالباً
          حالياً. يمكنك الحفظ، ولن يُنقل أحد، لكن الشعبة ستُعرض ممتلئة.
        </Notice>
      )}
    </FormSheet>
  );
}

/* ---------- add several ---------- */

const AddForm = z.object({
  gradeId: z.string().min(1, "اختر الصف"),
  count: z
    .string()
    .trim()
    .transform(toLatinDigits)
    .refine((v) => /^\d+$/.test(v), "اكتب عدداً")
    .refine((v) => Number(v) >= 1 && Number(v) <= 10, "من 1 إلى 10 شعب")
    .transform(Number),
  gender,
  capacity: capacityText,
});
type AddValues = z.input<typeof AddForm>;
type AddOutput = z.output<typeof AddForm>;

type AddSectionsSheetProps = Context & {
  siblings: readonly SectionListItem[];
  gradeId?: Id;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function AddSectionsSheet({
  branch,
  academicYearId,
  siblings,
  gradeId,
  open,
  onOpenChange,
}: AddSectionsSheetProps) {
  const add = useAddSections();
  const form = useForm<AddValues, unknown, AddOutput>({
    resolver: zodResolver(AddForm),
    defaultValues: {
      gradeId: gradeId ?? "",
      count: "2",
      gender: defaultGender(branch),
      capacity: "",
    },
  });
  const [g, count] = useWatch({
    control: form.control,
    name: ["gradeId", "count"],
  });
  const n = Number(toLatinDigits(String(count).trim()));
  const preview =
    g && Number.isInteger(n) && n >= 1 && n <= 10
      ? nextSectionNames(
          siblings.filter((s) => s.gradeId === g).map((s) => s.name),
          n,
        )
      : [];

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="إضافة عدة شعب"
      description={`${branch.name}: تُسمّى الشعب بالتتابع (أ، ب، ج…) بعد آخر شعبة في الصف.`}
      submitLabel="إضافة الشعب"
      form={form}
      needsBranch
      onSubmit={async (v) => {
        const created = await add.mutateAsync({
          branchId: branch.id,
          academicYearId,
          gradeId: v.gradeId,
          count: v.count,
          gender: v.gender,
          capacity: v.capacity,
        });
        toast.success(`تمت إضافة الشعب: ${created.length}`);
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="gradeId"
        label="الصف"
        required
        render={({ field, a11y }) => (
          <GradeSelect
            value={field.value}
            onChange={field.onChange}
            a11y={a11y}
          />
        )}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField
          control={form.control}
          name="count"
          label="عدد الشعب"
          required
          render={({ field, a11y }) => (
            <Input
              {...field}
              {...a11y}
              inputMode="numeric"
              dir="ltr"
              className="text-start"
              autoComplete="off"
            />
          )}
        />
        <FormField
          control={form.control}
          name="gender"
          label="الجنس"
          required
          render={({ field, a11y }) => (
            <GenderSelect
              value={field.value}
              onChange={field.onChange}
              branch={branch}
              a11y={a11y}
            />
          )}
        />
        <FormField
          control={form.control}
          name="capacity"
          label="السعة لكل شعبة"
          render={({ field, a11y }) => (
            <Input
              {...field}
              {...a11y}
              inputMode="numeric"
              dir="ltr"
              className="text-start"
              autoComplete="off"
            />
          )}
        />
      </div>
      {preview.length > 0 && (
        <p className="text-small text-muted-foreground">
          ستُضاف الشعب: {preview.join("، ")}
        </p>
      )}
    </FormSheet>
  );
}

/* ---------- copy from a year ---------- */

const CopyForm = z.object({
  fromYearId: z.string().min(1, "اختر العام الذي تُنسخ منه"),
});
type CopyValues = z.infer<typeof CopyForm>;

type CopySectionsSheetProps = Context & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CopySectionsSheet({
  branch,
  academicYearId,
  open,
  onOpenChange,
}: CopySectionsSheetProps) {
  const years = useAcademicYears();
  const copy = useCopySections();
  const form = useForm<CopyValues>({
    resolver: zodResolver(CopyForm),
    defaultValues: { fromYearId: "" },
  });
  const others = (years.data ?? []).filter((y) => y.id !== academicYearId);
  const target = years.data?.find((y) => y.id === academicYearId);

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="نسخ الشعب من عام سابق"
      description={`ينسخ شعب ${branch.name} (أسماءها وسعتها وقاعاتها) إلى ${target?.name ?? "العام المحدد"} بلا طلاب.`}
      submitLabel="نسخ الشعب"
      form={form}
      needsBranch
      onSubmit={async (v) => {
        const r = await copy.mutateAsync({
          branchId: branch.id,
          fromYearId: v.fromYearId,
          toYearId: academicYearId,
        });
        toast.success(
          r.skipped > 0
            ? `نُسخت ${r.created} شعبة وتخطّت ${r.skipped} (صف مؤرشف أو سياسة الفرع لا تسمح)`
            : `نُسخت الشعب: ${r.created}`,
        );
        onOpenChange(false);
      }}
    >
      {others.length === 0 ? (
        <Notice tone="info">لا توجد أعوام أخرى لنسخ الشعب منها.</Notice>
      ) : (
        <FormField
          control={form.control}
          name="fromYearId"
          label="انسخ من العام"
          required
          hint="يعمل النسخ على عام لا شعب فيه لهذا الفرع، ولا يُنسخ أي طالب."
          render={({ field, a11y }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue placeholder="اختر العام" />
              </SelectTrigger>
              <SelectContent>
                {others.map((y) => (
                  <SelectItem key={y.id} value={y.id}>
                    {y.name}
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
