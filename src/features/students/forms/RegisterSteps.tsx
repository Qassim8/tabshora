import type { ReactNode } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  useDuplicateStudentCheck,
  useGrades,
  useSections,
  useStages,
} from "@/hooks/queries";
import { genderLabels } from "@/shared/labels";
import { capacityState, genderPlacementProblem } from "@/shared/placement";
import { deriveFullName } from "@/shared/names";
import { useBranchMode } from "@/hooks/useBranchMode";
import { NameFields } from "./NameFields";
import { nameValuesToParts } from "./nameValues";
import { IdentityFields } from "./IdentityFields";
import { FormPhotoField } from "./PhotoField";
import { SensitiveFields } from "./SensitiveFields";
import type {
  Branch,
  CountryCode,
  GenderPolicy,
  SectionListItem,
} from "@/shared/schemas";
import type { GuardianEntry } from "./guardianEntry";
import type { RegisterFormInput } from "./registerSchema";

/* ---------- step 2: the student and their class ---------- */

export function StepStudent({
  canSensitive,
  canIdentity,
  residenceCountry,
  branch,
  yearName,
}: {
  canSensitive: boolean;
  canIdentity: boolean;
  residenceCountry: CountryCode;
  branch: Branch | undefined;
  yearName: string;
}) {
  const { control } = useFormContext<RegisterFormInput>();
  const [firstName, fatherName, grandfatherName, familyName, birthDate] =
    useWatch({
      control,
      name: [
        "firstName",
        "fatherName",
        "grandfatherName",
        "familyName",
        "birthDate",
      ],
    });
  const fullName = deriveFullName(
    nameValuesToParts({ firstName, fatherName, grandfatherName, familyName }),
  );
  const dup = useDuplicateStudentCheck({
    fullName,
    birthDate: birthDate ?? "",
  });

  return (
    <div className="grid gap-5">
      <NameFields autoFocus />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          control={control}
          name="gender"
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
                  onClick={() => field.onChange(value)}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
        />
        <FormField
          control={control}
          name="birthDate"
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
      </div>

      {dup.data && dup.data.matches.length > 0 && (
        <FormField
          control={control}
          name="confirmDuplicateStudent"
          label="تأكيد"
          render={({ field }) => (
            <Notice tone="warning" title="قد يكون الطالب مسجلاً من قبل">
              <p>يوجد طالب بالاسم وتاريخ الميلاد نفسيهما:</p>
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
                      ({m.studentNumber}
                      {m.branchName ? `، ${m.branchName}` : ""})
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center gap-2 pt-1">
                <Checkbox
                  id="confirm-dup-student"
                  checked={field.value}
                  onCheckedChange={(c) => field.onChange(c === true)}
                />
                <Label htmlFor="confirm-dup-student">
                  أؤكد أنه طالب مختلف وأريد المتابعة
                </Label>
              </div>
            </Notice>
          )}
        />
      )}
      {dup.data && dup.data.hiddenCount > 0 && (
        <Notice tone="warning" title="يوجد طالب بالبيانات نفسها في فرع آخر">
          <p className="text-muted-foreground">
            لا تظهر بياناته لأنه خارج صلاحياتك. تأكد من عدم تكرار التسجيل.
          </p>
        </Notice>
      )}

      <StepPlacement branch={branch} yearName={yearName} />

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-small font-medium">
          صورة الطالب <span className="text-muted-foreground">(اختيارية)</span>
        </legend>
        <FormPhotoField />
      </fieldset>

      <CollapsibleSection
        title="معلومات إضافية (اختياري)"
        description="هاتف الطالب، ملاحظات، الهوية، الصحة. يمكن إكمالها لاحقاً من ملف الطالب."
      >
        <div className="grid gap-6">
          <FormField
            control={control}
            name="phone"
            label="هاتف الطالب"
            render={({ field, a11y }) => (
              <PhoneInput {...field} {...a11y} className="sm:max-w-64" />
            )}
          />
          <FormField
            control={control}
            name="notes"
            label="ملاحظات عامة"
            hint="ملاحظات إدارية عادية. البيانات الصحية والخاصة تُكتب في قسمها."
            render={({ field, a11y }) => (
              <Textarea {...field} {...a11y} rows={2} />
            )}
          />
          {canIdentity && (
            <section className="grid gap-3">
              <h3 className="font-semibold">بيانات الهوية</h3>
              <p className="text-caption text-muted-foreground">
                لا تمنع التسجيل، وتظهر فقط للمخولين.
              </p>
              <IdentityFields residenceCountry={residenceCountry} />
            </section>
          )}
          {canSensitive && (
            <section className="grid gap-3">
              <h3 className="font-semibold">معلومات صحية وملاحظات خاصة</h3>
              <p className="text-caption text-muted-foreground">
                تظهر فقط للمخولين. مثل: حساسية، مرض مزمن، أدوية، قيود استلام
                الطالب.
              </p>
              <SensitiveFields />
            </section>
          )}
        </div>
      </CollapsibleSection>
    </div>
  );
}

/* ---------- the class (inside step 2) ---------- */

type PlacementProps = {
  branch: Branch | undefined;
  yearName: string;
};

export function StepPlacement({ branch, yearName }: PlacementProps) {
  const { single } = useBranchMode();
  const { control, setValue } = useFormContext<RegisterFormInput>();
  const [gradeId, sectionId, gender] = useWatch({
    control,
    name: ["gradeId", "sectionId", "gender"],
  });
  const stages = useStages();
  const grades = useGrades();
  const sections = useSections({ pageSize: 200 });

  const stageOptions = (stages.data ?? [])
    .filter((s) => s.archivedAt === null)
    .sort((a, b) => a.order - b.order);
  // One list of grades under the stage headings; a stage with a single grade
  // shows it directly (no heading), naming the stage beneath it.
  const gradeChoices = stageOptions.flatMap((stage) => {
    const own = (grades.data ?? [])
      .filter((g) => g.archivedAt === null && g.stageId === stage.id)
      .sort((a, b) => a.order - b.order);
    return own.map((g) =>
      own.length === 1
        ? { value: g.id, label: g.name, description: stage.name }
        : { value: g.id, label: g.name, group: stage.name },
    );
  });
  const sectionOptions = (sections.data?.items ?? [])
    .filter((s) => s.archivedAt === null && s.gradeId === gradeId)
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const selected = sectionOptions.find((s) => s.id === sectionId);

  return (
    <div className="grid gap-5">
      <p className="text-small text-muted-foreground">
        {single
          ? `الصف في العام ${yearName}.`
          : `الصف في ${branch?.name ?? "الفرع المحدد"}، العام ${yearName}. لتسجيله في فرع آخر غيّر الفرع من أعلى الصفحة.`}
      </p>

      <div className="grid gap-5 sm:grid-cols-3">
        <div className="grid content-start gap-2 sm:col-span-2">
          <Label htmlFor="reg-grade">الصف</Label>
          <Combobox
            id="reg-grade"
            value={gradeId || null}
            placeholder="اختر الصف"
            searchPlaceholder="ابحث عن صف…"
            options={gradeChoices}
            onChange={(v) => {
              const g = (grades.data ?? []).find((x) => x.id === v);
              setValue("stageId", g?.stageId ?? "");
              setValue("gradeId", v ?? "");
              // One usable section: pick it (two clicks fewer, DEC-028).
              const usable = (sections.data?.items ?? []).filter(
                (x) =>
                  x.archivedAt === null &&
                  x.gradeId === v &&
                  sectionProblem(gender, x, branch?.genderPolicy) === null,
              );
              setValue(
                "sectionId",
                usable.length === 1 ? (usable[0]?.id ?? "") : "",
              );
            }}
          />
        </div>
        <FormField
          control={control}
          name="sectionId"
          label="الشعبة"
          required
          render={({ field, a11y }) => (
            <Select
              value={field.value}
              disabled={!gradeId || sectionOptions.length === 0}
              onValueChange={field.onChange}
            >
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue placeholder="اختر الشعبة" />
              </SelectTrigger>
              <SelectContent>
                {sectionOptions.map((s) => {
                  const problem = sectionProblem(
                    gender,
                    s,
                    branch?.genderPolicy,
                  );
                  const cap = capacityState(s.capacity, s.activeCount);
                  return (
                    <SelectItem
                      key={s.id}
                      value={s.id}
                      disabled={problem !== null}
                    >
                      {s.name}
                      {cap.isFull ? " — ممتلئة" : ""}
                      {problem ? ` (${problem})` : ""}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      {gradeId && sections.data && sectionOptions.length === 0 && (
        <p className="text-small text-warning">
          لا توجد شعب لهذا الصف في {branch?.name ?? "هذا الفرع"}. اختر صفاً آخر،
          أو اطلب من مسؤول المدرسة إضافة شعبة.
        </p>
      )}
      {selected && <SectionStatus section={selected} />}

      <FormField
        control={control}
        name="startDate"
        label="تاريخ بدء الدراسة"
        required
        render={({ field, a11y }) => (
          <DateInput
            {...a11y}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            className="sm:max-w-64"
          />
        )}
      />
    </div>
  );
}

const sectionProblem = (
  gender: RegisterFormInput["gender"],
  section: Pick<SectionListItem, "gender">,
  policy: GenderPolicy | undefined,
): string | null =>
  gender ? genderPlacementProblem(gender, section, policy ?? "mixed") : null;

export function SectionStatus({ section }: { section: SectionListItem }) {
  const cap = capacityState(section.capacity, section.activeCount);
  return (
    <div className="grid gap-2">
      <p className="text-small">
        {section.gradeName} - {section.name}:{" "}
        <span className="tabular">
          {section.activeCount}
          {cap.capacity !== null ? ` / ${cap.capacity}` : ""}
        </span>{" "}
        طالب مسجل
        {cap.remaining !== null && !cap.isFull && (
          <span className="text-muted-foreground">
            {" "}
            (متبقي <span className="tabular">{cap.remaining}</span>)
          </span>
        )}
      </p>
      {cap.isFull && (
        <Notice tone="warning" title="الشعبة ممتلئة">
          <p>
            عدد المسجلين بلغ السعة المحددة. يمكنك المتابعة، لكن راجع سعة الشعبة
            أو اختر شعبة أخرى.
          </p>
        </Notice>
      )}
    </div>
  );
}

/* ---------- step 3: the summary above the save button ---------- */

export function RegisterSummary({
  sections,
  fees,
}: {
  sections: readonly SectionListItem[];
  /** The fees line ("المطلوب: …، مواعيد الدفع: 4"); null without fees. */
  fees: ReactNode;
}) {
  const { control } = useFormContext<RegisterFormInput>();
  const v = useWatch({ control });
  const name = deriveFullName(
    nameValuesToParts({
      firstName: v.firstName ?? "",
      fatherName: v.fatherName ?? "",
      grandfatherName: v.grandfatherName ?? "",
      familyName: v.familyName ?? "",
    }),
  );
  const section = sections.find((s) => s.id === v.sectionId);
  const guardians = (v.guardians ?? []) as GuardianEntry[];
  const payer = guardians.find((g) => g.isPayer);
  return (
    <section
      aria-label="ملخص التسجيل"
      className="grid gap-2 rounded-xl bg-muted/50 p-4 text-small"
    >
      <h3 className="text-base font-semibold">قبل الحفظ</h3>
      <ul className="grid gap-1">
        <li>
          الطالب: <span className="font-medium">{name || "—"}</span>
          {section && ` (${section.gradeName} - ${section.name})`}
        </li>
        <li>
          ولي الأمر الدافع:{" "}
          <span className="font-medium">{payer?.fullName ?? "—"}</span>
          {payer?.mode === "new" && " (جديد)"}
        </li>
        {fees && <li>{fees}</li>}
      </ul>
    </section>
  );
}
