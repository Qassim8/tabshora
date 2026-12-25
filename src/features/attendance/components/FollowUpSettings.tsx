import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { TemplateField } from "@/components/ui/template-field";
import {
  useSchoolSettings,
  useUpdateAttendancePolicy,
} from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { ABSENCE_VARIABLES, absenceMessage } from "@/shared/messages";
import { changedFields } from "@/shared/patch";
import {
  AttendancePolicy,
  DEFAULT_ATTENDANCE_POLICY,
} from "@/shared/schemas";

/** Arabic digits too; anything else is left for the schema to refuse. */
const toNumber = (text: string) => {
  const latin = text.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  return latin.trim() === "" ? Number.NaN : Number(latin);
};

/** The limit, the days it is counted over, and the message (the owner). */
export function FollowUpSettings({
  policy,
  onOpenChange,
}: {
  policy: AttendancePolicy;
  onOpenChange: (open: boolean) => void;
}) {
  const save = useUpdateAttendancePolicy();
  const school = useSchoolSettings().data;
  const today = useToday();
  const form = useForm<AttendancePolicy>({
    resolver: zodResolver(AttendancePolicy),
    defaultValues: policy,
  });
  const [limit, message] = useWatch({
    control: form.control,
    name: ["absenceLimit", "message"],
  });
  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title="إعدادات متابعة الغياب"
      description="متى يظهر الطالب في القائمة، وماذا يُكتب لولي الأمر."
      form={form}
      schoolWide
      onSubmit={async (v) => {
        await save.mutateAsync(changedFields(policy, v));
        toast.success("حُفظت إعدادات المتابعة");
        onOpenChange(false);
      }}
    >
      <NumberField
        name="absenceLimit"
        label="عدد أيام الغياب بلا عذر"
        hint="يظهر الطالب في القائمة عند بلوغ هذا العدد."
      />
      <NumberField
        name="windowDays"
        label="تُحسب خلال آخر (بالأيام)"
        hint="من 7 إلى 180 يوماً، واليوم منها."
      />
      <TemplateField<AttendancePolicy>
        name="message"
        label="الرسالة إلى ولي الأمر"
        vars={ABSENCE_VARIABLES}
        canEdit
        preview={absenceMessage(
          message ?? "",
          {
            guardianName: "عبدالله محمد",
            studentName: "سارة عبدالله",
            absentDays: limit || DEFAULT_ATTENDANCE_POLICY.absenceLimit,
            lastAbsence: today,
          },
          school?.name ?? "",
        )}
        onReset={() =>
          form.setValue("message", DEFAULT_ATTENDANCE_POLICY.message, {
            shouldDirty: true,
          })
        }
      />
    </FormSheet>
  );
}

function NumberField({
  name,
  label,
  hint,
}: {
  name: "absenceLimit" | "windowDays";
  label: string;
  hint: string;
}) {
  return (
    <FormField<AttendancePolicy, typeof name>
      name={name}
      label={label}
      required
      hint={hint}
      render={({ field, a11y }) => (
        <Input
          {...a11y}
          ref={field.ref}
          name={field.name}
          onBlur={field.onBlur}
          defaultValue={String(field.value)}
          onChange={(e) => field.onChange(toNumber(e.target.value))}
          inputMode="numeric"
          dir="ltr"
          className="w-28 text-center"
        />
      )}
    />
  );
}
