import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  useBranches,
  useQueryScope,
  useReenrollStudent,
  useSectionsIn,
} from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { useFormKey } from "@/hooks/useFormKey";
import { useModule } from "@/hooks/useModule";
import { usePermission } from "@/auth/usePermission";
import { StudentFeesStep } from "@/features/families/components/StudentFeesStep";
import { formatDateAr } from "@/shared/dates";
import { IsoDate, type Id, type Student } from "@/shared/schemas";
import { SectionStatus } from "./SectionStatus";
import { SectionPicker } from "./SectionPicker";

const makeSchema = (after: IsoDate | null) =>
  z
    .object({
      sectionId: z.string().min(1, "اختر الشعبة"),
      startDate: IsoDate.nullable().refine((v) => v !== null, "أدخل التاريخ"),
      reason: z.string().trim(),
    })
    .refine((v) => !after || v.startDate === null || v.startDate > after, {
      path: ["startDate"],
      message: after
        ? `يجب أن يكون بعد تاريخ الانسحاب (${formatDateAr(after)})`
        : "",
    });
type Input = z.input<ReturnType<typeof makeSchema>>;
type Values = z.output<ReturnType<typeof makeSchema>>;

type ReenrollSheetProps = {
  student: Student;
  /** Last end date in the selected year (the withdrawal), if any. */
  withdrawnOn: IsoDate | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Re-enrollment of a withdrawn student: only the section step. Same student
 * and guardians; a new enrollment, the old one stays closed.
 */
export function ReenrollSheet(props: ReenrollSheetProps) {
  // After re-enrolling, the new enrollment gets its fees step.
  const [feesStep, setFeesStep] = useState(false);
  if (!props.open)
    return feesStep ? (
      <StudentFeesStep
        studentId={props.student.id}
        title="رسوم التسجيل الجديد"
        description={props.student.fullName}
        onDone={() => setFeesStep(false)}
      />
    ) : null;
  return <ReenrollForm {...props} onReenrolled={setFeesStep} />;
}

function ReenrollForm({
  student,
  withdrawnOn,
  onOpenChange,
  onReenrolled,
}: ReenrollSheetProps & { onReenrolled: (withFees: boolean) => void }) {
  const scope = useQueryScope();
  const today = useToday();
  const schema = useMemo(() => makeSchema(withdrawnOn), [withdrawnOn]);
  const branches = useBranches();
  const branch = branches.data?.find((b) => b.id === scope.branchId);
  const sections = useSectionsIn(scope.branchId, scope.academicYearId);
  const reenroll = useReenrollStudent();
  const key = useFormKey();
  const feesOn = useModule("fees");
  const canFees =
    usePermission("update", "fees", { branchId: scope.branchId }) && feesOn;
  const form = useForm<Input, unknown, Values>({
    resolver: zodResolver(schema),
    defaultValues: { sectionId: "", startDate: today, reason: "" },
  });
  const sectionId = useWatch({ control: form.control, name: "sectionId" });
  const section = sections.data?.items.find((s) => s.id === sectionId);

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title="إعادة قيد الطالب"
      description={`${student.fullName} · ${branch?.name ?? ""}`}
      form={form}
      submitLabel="إعادة التسجيل"
      needsBranch
      onSubmit={async (v) => {
        if (!v.startDate) return;
        await reenroll.mutateAsync({
          key,
          studentId: student.id,
          input: {
            sectionId: v.sectionId as Id,
            startDate: v.startDate,
            reason: v.reason,
          },
        });
        toast.success(`أُعيد قيد ${student.fullName}`);
        onReenrolled(canFees);
        onOpenChange(false);
      }}
    >
      <p className="text-small text-muted-foreground">
        يبقى الطالب وأولياء أمره كما هم. يُفتح قيد جديد، ويبقى قيد الانسحاب في
        السجل.
      </p>
      <FormField
        control={form.control}
        name="sectionId"
        label="الشعبة"
        required
        render={({ field, a11y }) => (
          <SectionPicker
            {...a11y}
            sections={sections.data?.items ?? []}
            loading={sections.isLoading}
            value={field.value || null}
            onChange={(v) => field.onChange(v ?? "")}
            gender={student.gender}
            policy={branch?.genderPolicy ?? "mixed"}
          />
        )}
      />
      {section && <SectionStatus section={section} />}
      <FormField
        control={form.control}
        name="startDate"
        label="تاريخ بداية التسجيل"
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
      <FormField
        control={form.control}
        name="reason"
        label="ملاحظة"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={2} />}
      />
    </FormSheet>
  );
}
