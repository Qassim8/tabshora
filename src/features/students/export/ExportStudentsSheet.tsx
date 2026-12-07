import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { CheckIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useBranches, useExportStudents, useQueryScope } from "@/hooks/queries";
import { useModule } from "@/hooks/useModule";
import { excelFileName, exportWorkbook } from "@/lib/excel";
import {
  accountStandingLabels,
  genderLabels,
  studentStatusLabels,
} from "@/shared/labels";
import {
  EXPORT_PRESETS,
  ExportGroup,
  type ExportPreset,
} from "@/shared/schemas";
import { cn } from "@/lib/utils";
import { useClassOptions } from "../hooks/useClassOptions";
import type { StudentFilters } from "../hooks/useStudentFilters";
import { exportGroupLabels, studentsWorkbook } from "./studentsWorkbook";

const Schema = z.object({
  scope: z.enum(["filtered", "all"]),
  groups: z.array(ExportGroup).min(1, "اختر مجموعة واحدة على الأقل"),
});
type Values = z.infer<typeof Schema>;

const presetLabels: Record<ExportPreset, string> = {
  full: "سجل كامل",
  admin: "للإدارة",
  accounting: "للمحاسبة",
};

const STAGES = ["جمع البيانات", "بناء الملف", "الحفظ"] as const;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: StudentFilters;
  isFiltered: boolean;
};

/** Options for the full Excel export of the students list (§5.4, §13.3). */
export function ExportStudentsSheet(props: Props) {
  if (!props.open) return null;
  return <ExportForm {...props} />;
}

function ExportForm({ onOpenChange, filters, isFiltered }: Props) {
  const scope = useQueryScope();
  const branches = useBranches();
  const branchName = branches.data?.find((b) => b.id === scope.branchId)?.name;
  const exportStudents = useExportStudents();
  const canFeesFilter = usePermission("view", "fees");
  const classes = useClassOptions(filters.stageId, filters.gradeId);

  // Groups the caller cannot have are not offered at all.
  const identityOn = useModule("identity");
  const feesOn = useModule("fees");
  const can = {
    basic: true,
    enrollment: true,
    guardians: usePermission("view", "guardians"),
    identity: usePermission("export", "student_identity") && identityOn,
    finance: usePermission("view", "fees") && feesOn,
    sensitive: usePermission("view", "student_sensitive"),
  } satisfies Record<ExportGroup, boolean>;
  const available = ExportGroup.options.filter((g) => can[g]);
  const presetGroups = (p: ExportPreset) =>
    EXPORT_PRESETS[p].filter((g) => can[g]);

  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: {
      scope: isFiltered ? "filtered" : "all",
      groups: presetGroups("admin"),
    },
  });
  const groups = useWatch({ control: form.control, name: "groups" });
  const [stage, setStage] = useState<number | null>(null);

  const label = (
    options: { value: string; label: string }[],
    id: string | null,
  ) => options.find((o) => o.value === id)?.label;
  const filtersText = (s: Values["scope"]) => {
    if (s === "all") return "كل الطلاب في العام المحدد";
    const parts = [
      filters.q && `بحث: «${filters.q}»`,
      label(classes.stageOptions, filters.stageId),
      label(classes.gradeOptions, filters.gradeId),
      label(classes.sectionOptions, filters.sectionId),
      filters.status && studentStatusLabels[filters.status],
      filters.gender && genderLabels[filters.gender],
      canFeesFilter &&
        filters.standing &&
        accountStandingLabels[filters.standing],
    ].filter(Boolean);
    return parts.length > 0 ? `المرشحات: ${parts.join("، ")}` : "كل الطلاب";
  };

  const run = async (v: Values) => {
    try {
      setStage(0);
      const data = await exportStudents.mutateAsync({
        scope: v.scope,
        groups: v.groups,
        ...(v.scope === "filtered"
          ? {
              search: filters.q || undefined,
              stageId: filters.stageId ?? undefined,
              gradeId: filters.gradeId ?? undefined,
              sectionId: filters.sectionId ?? undefined,
              status: filters.status ?? undefined,
              gender: filters.gender ?? undefined,
              standing: canFeesFilter
                ? (filters.standing ?? undefined)
                : undefined,
            }
          : {}),
      });
      setStage(1);
      // Let the progress paint before the (synchronous) layout work.
      await new Promise((r) => setTimeout(r, 0));
      const sheets = studentsWorkbook(data, filtersText(v.scope));
      setStage(2);
      await exportWorkbook(
        excelFileName(
          `سجل-الطلاب-${branchName ?? "كل-الفروع"}`,
          data.meta.generatedLocal.slice(0, 10),
        ),
        sheets,
      );
      toast.success(`تم التصدير. عدد الطلاب: ${data.students.length}`, {
        description: "سُجّلت عملية التصدير في سجل العمليات.",
      });
      form.reset(v);
      onOpenChange(false);
    } catch (e) {
      setStage(null);
      throw e instanceof Error ? e : new Error("تعذّر التصدير");
    }
  };

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title="تصدير الطلاب إلى Excel"
      description={branchName ?? "كل الفروع"}
      form={form}
      onSubmit={run}
      submitLabel="تصدير"
      size="lg"
    >
      <FormField
        control={form.control}
        name="scope"
        label="النطاق"
        render={({ field, a11y }) => (
          <RadioGroup
            {...a11y}
            value={field.value}
            onValueChange={field.onChange}
            className="grid gap-3"
          >
            <ScopeOption
              value="filtered"
              title="النتائج الحالية"
              text={`${filtersText("filtered")} (كل الصفحات)`}
            />
            <ScopeOption
              value="all"
              title={`كل طلاب ${branchName ? "الفرع" : "المدرسة"}`}
              text="في العام الدراسي المحدد، دون المرشحات"
            />
          </RadioGroup>
        )}
      />

      <div className="grid gap-2">
        <p className="text-small font-medium">قوالب جاهزة</p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(presetLabels) as ExportPreset[]).map((p) => {
            const value = presetGroups(p);
            const active =
              value.length === groups.length &&
              value.every((g) => groups.includes(g));
            return (
              <Button
                key={p}
                type="button"
                size="sm"
                variant={active ? "secondary" : "outline"}
                aria-pressed={active}
                onClick={() =>
                  form.setValue("groups", value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              >
                {active && <CheckIcon />}
                {presetLabels[p]}
              </Button>
            );
          })}
        </div>
      </div>

      <FormField
        control={form.control}
        name="groups"
        label="الأعمدة"
        hint="ما لا تملك صلاحيته أو وحدته معطلة لا يظهر هنا."
        render={({ field }) => (
          <ul className="grid gap-2 sm:grid-cols-2">
            {available.map((g) => {
              const id = `export-group-${g}`;
              const checked = g === "basic" || field.value.includes(g);
              return (
                <li key={g} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={g === "basic"}
                    onCheckedChange={(on) =>
                      field.onChange(
                        on === true
                          ? [...new Set([...field.value, g])]
                          : field.value.filter((x) => x !== g),
                      )
                    }
                  />
                  <Label htmlFor={id} className="font-normal">
                    {exportGroupLabels[g]}
                  </Label>
                </li>
              );
            })}
          </ul>
        )}
      />

      <p className="text-caption text-muted-foreground">
        ثلاث أوراق: الطلاب، وأولياء الأمور (عند اختيار ولي الأمر)، وملخص.
        المبالغ بعملتها دون جمع بين العملات. تُسجَّل العملية في سجل العمليات.
      </p>

      {stage !== null && (
        <ol role="status" aria-label="تقدم التصدير" className="grid gap-1.5">
          {STAGES.map((s, i) => (
            <li
              key={s}
              className={cn(
                "flex items-center gap-2 text-small",
                i < stage && "text-success",
                i === stage && "font-medium",
                i > stage && "text-muted-foreground",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "size-2 rounded-full",
                  i < stage
                    ? "bg-success"
                    : i === stage
                      ? "animate-pulse bg-primary"
                      : "bg-muted",
                )}
              />
              {s}
              {i < stage && " ✓"}
            </li>
          ))}
        </ol>
      )}
    </FormSheet>
  );
}

function ScopeOption({
  value,
  title,
  text,
}: {
  value: string;
  title: string;
  text: string;
}) {
  const id = `export-scope-${value}`;
  return (
    <div className="flex items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary">
      <RadioGroupItem id={id} value={value} />
      <Label htmlFor={id} className="grid gap-0.5 font-normal">
        <span className="font-medium">{title}</span>
        <span className="text-caption text-muted-foreground">{text}</span>
      </Label>
    </div>
  );
}
