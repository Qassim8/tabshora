import { useMemo } from "react";
import {
  useFieldArray,
  useFormContext,
  useWatch,
  type FieldErrors,
} from "react-hook-form";
import { Link } from "react-router";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { PhoneInput } from "@/components/ui/phone-input";
import { KeyValueList } from "@/components/ui/key-value-list";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { PhoneText } from "@/components/ui/phone-text";
import { RadioGroup } from "@/components/ui/radio-group";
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
import { formatDateAr } from "@/shared/dates";
import { genderLabels, guardianRelationLabels } from "@/shared/labels";
import { capacityState, genderPlacementProblem } from "@/shared/placement";
import { deriveFullName } from "@/shared/names";
import { NameFields } from "./NameFields";
import { nameValuesToParts } from "./nameValues";
import { normalizePhone } from "@/shared/phone";
import { hasSensitiveContent } from "@/shared/schemas";
import { IdentityFields } from "./IdentityFields";
import { FormPhotoField } from "./PhotoField";
import { SensitiveFields } from "./SensitiveFields";
import { valuesToSensitive } from "./sensitiveValues";
import type {
  Branch,
  CountryCode,
  GenderPolicy,
  IsoDate,
  SectionListItem,
} from "@/shared/schemas";
import { GuardianEntryCard } from "./GuardianEntryCard";
import { GuardianPicker } from "./GuardianPicker";
import { MAX_GUARDIANS, type GuardianEntry } from "./guardianEntry";
import type { RegisterFormInput } from "./registerSchema";

/* ---------- step 1: the student ---------- */

export function StepStudent({
  canSensitive,
  canIdentity,
  residenceCountry,
}: {
  canSensitive: boolean;
  canIdentity: boolean;
  residenceCountry: CountryCode;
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
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-small font-medium">
          صورة الطالب <span className="text-muted-foreground">(اختيارية)</span>
        </legend>
        <FormPhotoField />
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          control={control}
          name="gender"
          label="الجنس"
          required
          render={({ field, a11y }) => (
            <Select
              value={field.value ?? ""}
              onValueChange={(v) => field.onChange(v)}
            >
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue placeholder="اختر" />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(genderLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
      <FormField
        control={control}
        name="phone"
        label="هاتف الطالب"
        hint="اختياري"
        render={({ field, a11y }) => (
          <PhoneInput {...field} {...a11y} className="sm:max-w-64" />
        )}
      />
      {dup.data && dup.data.matches.length > 0 && (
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
          <p className="text-muted-foreground">
            يمكنك المتابعة إن كان طالباً مختلفاً؛ سنطلب منك تأكيد ذلك قبل الحفظ.
          </p>
        </Notice>
      )}
      {dup.data && dup.data.hiddenCount > 0 && (
        <Notice tone="warning" title="يوجد طالب بالبيانات نفسها في فرع آخر">
          <p className="text-muted-foreground">
            لا تظهر بياناته لأنه خارج صلاحياتك. تأكد من عدم تكرار التسجيل.
          </p>
        </Notice>
      )}
      <FormField
        control={control}
        name="notes"
        label="ملاحظات عامة"
        hint="ملاحظات إدارية عادية. البيانات الصحية والخاصة تُكتب أدناه."
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={2} />}
      />
      {canSensitive && (
        <CollapsibleSection
          title="معلومات صحية وملاحظات خاصة"
          description="اختيارية. تظهر فقط للمخولين. مثل: حساسية، مرض مزمن، أدوية، قيود استلام الطالب."
        >
          <SensitiveFields />
        </CollapsibleSection>
      )}
      {canIdentity && (
        <CollapsibleSection
          title="بيانات الهوية"
          description="اختيارية ولا تمنع التسجيل. تظهر فقط للمخولين، ويمكن إكمالها لاحقاً من ملف الطالب."
        >
          <IdentityFields residenceCountry={residenceCountry} />
        </CollapsibleSection>
      )}
    </div>
  );
}

/* ---------- step 2: guardians ---------- */

export function StepGuardians() {
  const {
    control,
    setValue,
    formState: { errors },
  } = useFormContext<RegisterFormInput>();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "guardians",
    keyName: "rhfId",
  });
  const entries = useWatch({ control, name: "guardians" });

  const payerKey = entries.find((e) => e.isPayer)?.key ?? "";
  const setPayer = (key: string) =>
    entries.forEach((e, i) =>
      setValue(`guardians.${i}.isPayer`, e.key === key, { shouldDirty: true }),
    );

  const excludeIds = useMemo(
    () => new Set(entries.flatMap((e) => (e.guardianId ? [e.guardianId] : []))),
    [entries],
  );
  const excludePhones = useMemo(
    () =>
      new Set(
        entries.flatMap((e) => {
          const p = normalizePhone(e.phone);
          return p ? [p] : [];
        }),
      ),
    [entries],
  );
  const rootMessage = (errors.guardians as FieldErrors | undefined)?.message;
  const message =
    typeof rootMessage === "string"
      ? rootMessage
      : errors.guardians?.root?.message;

  return (
    <div className="grid gap-5">
      <p className="text-small text-muted-foreground">
        ابحث أولاً عن ولي الأمر برقم هاتفه: إن كان لديه أبناء مسجلون فاربطه ولا
        تنشئ سجلاً جديداً. يلزم ولي أمر واحد على الأقل، وولي أمر واحد فقط يُحدَّد
        كدافع للرسوم.
      </p>

      {entries.length > 0 && (
        <RadioGroup
          value={payerKey}
          onValueChange={setPayer}
          aria-label="الدافع للرسوم"
        >
          <ul className="grid gap-3">
            {fields.map((f, i) => {
              const entry = entries[i];
              if (!entry) return null;
              return (
                <GuardianEntryCard
                  key={f.rhfId}
                  index={i}
                  entry={entry}
                  onRemove={() => {
                    const wasPayer = entry.isPayer;
                    remove(i);
                    // The payer left: the first remaining guardian takes over.
                    if (wasPayer) {
                      const rest = entries.filter((_, j) => j !== i);
                      rest.forEach((_, j) =>
                        setValue(`guardians.${j}.isPayer`, j === 0),
                      );
                    }
                  }}
                />
              );
            })}
          </ul>
        </RadioGroup>
      )}

      {message && (
        <p role="alert" className="text-caption font-medium text-destructive">
          {message}
        </p>
      )}

      {entries.length < MAX_GUARDIANS ? (
        <GuardianPicker
          excludeIds={excludeIds}
          excludePhones={excludePhones}
          isFirst={entries.length === 0}
          makePayer={entries.length === 0}
          relationFor={(which) => (which === "first" ? "father" : "mother")}
          onAdd={(entry: GuardianEntry) =>
            append(entry, { shouldFocus: false })
          }
        />
      ) : (
        <Notice tone="info">بلغت الحد الأقصى لأولياء الأمور.</Notice>
      )}
    </div>
  );
}

/* ---------- step 3: placement ---------- */

type PlacementProps = {
  branch: Branch | undefined;
  yearName: string;
};

export function StepPlacement({ branch, yearName }: PlacementProps) {
  const { control, setValue } = useFormContext<RegisterFormInput>();
  const [stageId, gradeId, sectionId, gender] = useWatch({
    control,
    name: ["stageId", "gradeId", "sectionId", "gender"],
  });
  const stages = useStages();
  const grades = useGrades();
  const sections = useSections({ pageSize: 200 });

  const stageOptions = (stages.data ?? [])
    .filter((s) => s.archivedAt === null)
    .sort((a, b) => a.order - b.order);
  const gradeOptions = (grades.data ?? [])
    .filter((g) => g.archivedAt === null && g.stageId === stageId)
    .sort((a, b) => a.order - b.order);
  const sectionOptions = (sections.data?.items ?? [])
    .filter((s) => s.archivedAt === null && s.gradeId === gradeId)
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const selected = sectionOptions.find((s) => s.id === sectionId);

  return (
    <div className="grid gap-5">
      <KeyValueList
        columns={2}
        items={[
          { label: "الفرع", value: branch?.name },
          { label: "العام الدراسي", value: yearName },
        ]}
      />
      <p className="text-caption text-muted-foreground">
        الفرع والعام يأتيان من شريط السياق أعلى الصفحة. لتسجيل طالب في فرع آخر
        غيّر الفرع أولاً.
      </p>

      <div className="grid gap-5 sm:grid-cols-3">
        <div className="grid content-start gap-2">
          <Label htmlFor="reg-stage">المرحلة</Label>
          <Select
            value={stageId}
            onValueChange={(v) => {
              setValue("stageId", v);
              setValue("gradeId", "");
              setValue("sectionId", "");
            }}
          >
            <SelectTrigger id="reg-stage" className="w-full">
              <SelectValue placeholder="اختر المرحلة" />
            </SelectTrigger>
            <SelectContent>
              {stageOptions.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="reg-grade">الصف</Label>
          <Select
            value={gradeId}
            disabled={!stageId}
            onValueChange={(v) => {
              setValue("gradeId", v);
              setValue("sectionId", "");
            }}
          >
            <SelectTrigger id="reg-grade" className="w-full">
              <SelectValue placeholder="اختر الصف" />
            </SelectTrigger>
            <SelectContent>
              {gradeOptions.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <FormField
          control={control}
          name="sectionId"
          label="الشعبة"
          required
          render={({ field, a11y }) => (
            <Select
              value={field.value}
              disabled={!gradeId}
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

/* ---------- step 4: review ---------- */

type ReviewProps = {
  branch: Branch | undefined;
  yearName: string;
  sections: readonly SectionListItem[];
  canSensitive: boolean;
  /** After the save the new student would match itself; stop warning. */
  saved?: boolean;
};

export function StepReview({
  branch,
  yearName,
  sections,
  canSensitive,
  saved = false,
}: ReviewProps) {
  const { control } = useFormContext<RegisterFormInput>();
  const v = useWatch({ control });
  const studentFullName = deriveFullName(
    nameValuesToParts({
      firstName: v.firstName ?? "",
      fatherName: v.fatherName ?? "",
      grandfatherName: v.grandfatherName ?? "",
      familyName: v.familyName ?? "",
    }),
  );
  const dup = useDuplicateStudentCheck({
    fullName: studentFullName,
    birthDate: (v.birthDate ?? "") as IsoDate | "",
  });
  const section = sections.find((s) => s.id === v.sectionId);
  const guardians = (v.guardians ?? []) as GuardianEntry[];
  const hasDuplicate = !saved && (dup.data?.matches.length ?? 0) > 0;
  const sensitiveFilled =
    canSensitive &&
    hasSensitiveContent(
      valuesToSensitive({
        allergies: v.allergies ?? "",
        chronicConditions: v.chronicConditions ?? "",
        medications: v.medications ?? "",
        pickupRestrictions: (v.pickupRestrictions ?? []).map((r) => ({
          personName: r.personName ?? "",
          reason: r.reason ?? "",
        })),
        otherNotes: v.otherNotes ?? "",
      }),
    );

  return (
    <div className="grid gap-6">
      <section className="grid gap-3">
        <h3 className="text-body font-semibold">بيانات الطالب</h3>
        <KeyValueList
          items={[
            { label: "الاسم", value: studentFullName },
            { label: "الجنس", value: v.gender ? genderLabels[v.gender] : null },
            {
              label: "تاريخ الميلاد",
              value: v.birthDate ? formatDateAr(v.birthDate) : null,
            },
            {
              label: "هاتف الطالب",
              value: v.phone ? <PhoneText value={v.phone} /> : null,
            },
            { label: "ملاحظات", value: v.notes, wide: true },
            ...(sensitiveFilled
              ? [{ label: "بيانات حساسة", value: "ستُحفظ مع الملف", wide: true }]
              : []),
          ]}
        />
      </section>

      <section className="grid gap-3">
        <h3 className="text-body font-semibold">أولياء الأمور</h3>
        <ul className="grid gap-2">
          {guardians.map((g) => (
            <li
              key={g.key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2"
            >
              <span>
                {g.fullName}{" "}
                <span className="text-muted-foreground">
                  ({guardianRelationLabels[g.relation]}
                  {g.isPayer ? "، الدافع للرسوم" : ""})
                </span>
              </span>
              <PhoneText value={g.phone} className="text-muted-foreground" />
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-3">
        <h3 className="text-body font-semibold">التسجيل</h3>
        <KeyValueList
          items={[
            { label: "الفرع", value: branch?.name },
            { label: "العام الدراسي", value: yearName },
            {
              label: "الصف والشعبة",
              value: section ? `${section.gradeName} - ${section.name}` : null,
            },
            {
              label: "تاريخ البدء",
              value: v.startDate ? formatDateAr(v.startDate) : null,
            },
          ]}
        />
        {section && <SectionStatus section={section} />}
      </section>

      {hasDuplicate && (
        <FormField
          control={control}
          name="confirmDuplicateStudent"
          label="تأكيد"
          render={({ field }) => (
            <Notice tone="warning" title="قد يكون الطالب مسجلاً من قبل">
              <p>
                يوجد طالب بالاسم وتاريخ الميلاد نفسيهما:{" "}
                {dup.data?.matches.map((m) => m.fullName).join("، ")}
              </p>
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
    </div>
  );
}
