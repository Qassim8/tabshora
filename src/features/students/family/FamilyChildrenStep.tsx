import { useState } from "react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { Link } from "react-router";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import {
  useBranches,
  useDuplicateStudentCheck,
  useQueryScope,
  useSections,
} from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { deriveFullName } from "@/shared/names";
import { genderLabels } from "@/shared/labels";
import {
  hasSensitiveContent,
  type GenderPolicy,
  type SectionListItem,
} from "@/shared/schemas";
import { nameValuesToParts } from "../forms/nameValues";
import { SectionPicker } from "../forms/SectionPicker";
import { SensitiveFields } from "../forms/SensitiveFields";
import { valuesToSensitive } from "../forms/sensitiveValues";
import {
  MAX_CHILDREN,
  blankChild,
  namesFromFather,
  type FamilyFormInput,
} from "./familyForm";

type Child = FamilyFormInput["children"][number];

/**
 * Step 2 (DEC-042): one card per child, added and removed in place. Each card
 * has the name parts, gender, birth date and class. A card with a filled name
 * collapses to a one-line header only when another is being edited, so a
 * family of five stays short.
 */
export function FamilyChildrenStep() {
  const { control, getValues } = useFormContext<FamilyFormInput>();
  const today = useToday();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "children",
  });
  const [open, setOpen] = useState<string | null>(null);
  const sections = useSections({ pageSize: 200 });
  const scope = useQueryScope();
  const branch = useBranches().data?.find((b) => b.id === scope.branchId);
  const canHealth = usePermission("update", "student_sensitive", {
    branchId: scope.branchId,
  });
  const usable = (sections.data?.items ?? []).filter(
    (s) => s.branchId === scope.branchId && s.archivedAt === null,
  );

  const add = () => {
    const child: Child = blankChild(today);
    // The new child takes the father's names and the previous child's class.
    const g = getValues("guardian");
    const last = getValues("children").at(-1);
    const names =
      g.relation === "father" && g.fullName ? namesFromFather(g.fullName) : null;
    if (names) Object.assign(child, names);
    if (last?.familyName) child.familyName = last.familyName;
    if (last?.fatherName) child.fatherName = last.fatherName;
    if (last?.grandfatherName) child.grandfatherName = last.grandfatherName;
    append(child);
    setOpen(child.key);
  };

  return (
    <div className="grid gap-4">
      <p className="text-small text-muted-foreground">
        سجّل كل أبناء هذا الولي دفعة واحدة؛ الخصم والمواعيد تُحسب على الأسرة كلها.
      </p>
      <ol className="grid gap-4" aria-label="الأبناء">
        {fields.map((f, i) => (
          <li key={f.id}>
            <ChildCard
              index={i}
              total={fields.length}
              sections={usable}
              policy={branch?.genderPolicy ?? "mixed"}
              loading={sections.isPending}
              canHealth={canHealth}
              onRemove={() => remove(i)}
              focusKey={open === f.key}
            />
          </li>
        ))}
      </ol>
      {fields.length < MAX_CHILDREN ? (
        <Button
          type="button"
          variant="outline"
          className="h-12 justify-self-start"
          onClick={add}
        >
          <PlusIcon />
          إضافة ابن آخر
        </Button>
      ) : (
        <p className="text-small text-muted-foreground">
          بلغت الحد الأقصى ({MAX_CHILDREN}). سجّل بقية الأبناء بعد الحفظ بـ«إضافة
          ابن».
        </p>
      )}
    </div>
  );
}

function ChildCard({
  index,
  total,
  sections,
  policy,
  loading,
  canHealth,
  onRemove,
  focusKey,
}: {
  index: number;
  total: number;
  sections: readonly SectionListItem[];
  policy: GenderPolicy;
  loading: boolean;
  /** May write health and pickup notes (`student_sensitive:update`). */
  canHealth: boolean;
  onRemove: () => void;
  focusKey: boolean;
}) {
  const { control, setValue, formState } = useFormContext<FamilyFormInput>();
  const p = `children.${index}` as const;
  const c = useWatch({ control, name: p });
  const full = deriveFullName(
    nameValuesToParts({
      firstName: c.firstName ?? "",
      fatherName: c.fatherName ?? "",
      grandfatherName: c.grandfatherName ?? "",
      familyName: c.familyName ?? "",
    }),
  );
  const dup = useDuplicateStudentCheck({
    fullName: full,
    birthDate: c.birthDate ?? "",
  });
  const id = `child-${index}`;
  return (
    <section
      aria-label={`الابن ${index + 1}`}
      className="grid gap-5 rounded-xl border bg-card p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">
          الابن {index + 1}
          {full && (
            <span className="ms-2 font-normal text-muted-foreground">
              {full}
            </span>
          )}
        </h3>
        {total > 1 && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`حذف الابن ${index + 1}`}
            onClick={onRemove}
          >
            <Trash2Icon />
          </Button>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          control={control}
          name={`${p}.firstName`}
          label="الاسم الأول"
          required
          render={({ field, a11y }) => (
            <Input
              {...field}
              {...a11y}
              autoComplete="off"
              autoFocus={focusKey || (index === 0 && total === 1)}
            />
          )}
        />
        <FormField
          control={control}
          name={`${p}.fatherName`}
          label="اسم الأب"
          required
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name={`${p}.grandfatherName`}
          label="اسم الجد"
          hint="اختياري"
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name={`${p}.familyName`}
          label="اسم العائلة"
          required
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={control}
          name={`${p}.gender`}
          label="الجنس"
          required
          render={({ field, a11y }) => (
            <div
              role="radiogroup"
              {...a11y}
              className="grid grid-cols-2 gap-2"
            >
              {Object.entries(genderLabels).map(([value, label]) => (
                <Button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={field.value === value}
                  variant={field.value === value ? "secondary" : "outline"}
                  className={
                    field.value === value
                      ? "border-primary text-primary"
                      : undefined
                  }
                  onClick={() => {
                    field.onChange(value);
                    setValue(`${p}.sectionId`, "");
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
        />
        <FormField
          control={control}
          name={`${p}.birthDate`}
          label="تاريخ الميلاد"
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
        <FormField
          control={control}
          name={`${p}.sectionId`}
          label="الصف والشعبة"
          required
          hint={c.gender ? undefined : "اختر الجنس أولاً"}
          render={({ field, a11y }) => (
            <SectionPicker
              {...a11y}
              sections={sections}
              value={field.value === "" ? null : field.value}
              onChange={(v) => field.onChange(v ?? "")}
              gender={c.gender ?? "male"}
              policy={policy}
              loading={loading}
            />
          )}
        />
      </div>

      {dup.data && dup.data.matches.length > 0 && (
        <Notice tone="warning" title="قد يكون الطالب مسجلاً من قبل">
          <ul className="list-disc ps-5">
            {dup.data.matches.map((m) => (
              <li key={m.id}>
                <Link
                  to={`/students/${m.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline"
                >
                  {m.fullName}
                </Link>{" "}
                <span className="tabular text-muted-foreground">
                  ({m.studentNumber})
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2 pt-1">
            <Checkbox
              id={`${id}-dup`}
              checked={c.confirmDuplicateStudent}
              onCheckedChange={(v) =>
                setValue(`${p}.confirmDuplicateStudent`, v === true, {
                  shouldDirty: true,
                })
              }
            />
            <Label htmlFor={`${id}-dup`}>
              أؤكد أنه طالب مختلف وأريد المتابعة
            </Label>
          </div>
        </Notice>
      )}

      {canHealth && (
        <CollapsibleSection
          title="الصحة ومن لا يُسمح له بالاستلام"
          description="اختياري: الحساسية والأمراض المزمنة والأدوية، ومن لا يستلم الطالب."
          badge={
            hasSensitiveContent(valuesToSensitive(c.sensitive)) ? (
              <span className="text-primary">(مضافة)</span>
            ) : undefined
          }
          forceOpen={Boolean(formState.errors.children?.[index]?.sensitive)}
        >
          <SensitiveFields base={`${p}.sensitive`} />
        </CollapsibleSection>
      )}
    </section>
  );
}
