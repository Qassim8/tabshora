import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { NameFields } from "./NameFields";
import { FormPhotoField } from "./PhotoField";
import { NAME_SHAPE, namePartsToValues, nameValuesToParts } from "./nameValues";
import { PhoneInput } from "@/components/ui/phone-input";
import { SheetPanel } from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/ui/query-state";
import { Textarea } from "@/components/ui/textarea";
import { useStudent, useUpdateStudent } from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { genderLabels } from "@/shared/labels";
import { Gender, IsoDate, type Id, type Student } from "@/shared/schemas";

const present =
  <T,>() =>
  (v: T | null): v is T =>
    v !== null;

const makeSchema = (today: IsoDate) =>
  z
    .object({
      ...NAME_SHAPE,
      gender: Gender,
      birthDate: IsoDate.nullable().refine(
        present<IsoDate>(),
        "أدخل تاريخ الميلاد",
      ),
      phone: z.string().trim(),
      notes: z.string().trim(),
      photoAttachmentId: z.string().nullable(),
    })
    .refine((v) => v.birthDate <= today, {
      path: ["birthDate"],
      message: "تاريخ الميلاد لا يمكن أن يكون في المستقبل",
    });
type Input = z.input<ReturnType<typeof makeSchema>>;
type Values = z.output<ReturnType<typeof makeSchema>>;

type EditStudentSheetProps = {
  /** null = closed. */
  studentId: Id | null;
  onOpenChange: (open: boolean) => void;
};

/** Loads the student, then edits their basic data (not guardians or placement). */
export function EditStudentSheet({
  studentId,
  onOpenChange,
}: EditStudentSheetProps) {
  const student = useStudent(studentId);
  if (studentId === null) return null;
  return (
    <QueryState
      query={student}
      loading={
        <SheetPanel
          open
          onOpenChange={onOpenChange}
          title="تعديل بيانات الطالب"
        >
          <p role="status" className="text-muted-foreground">
            جارٍ تحميل البيانات…
          </p>
        </SheetPanel>
      }
    >
      {(data) => (
        <EditStudentForm
          key={data.student.id}
          student={data.student}
          onOpenChange={onOpenChange}
        />
      )}
    </QueryState>
  );
}

function EditStudentForm({
  student,
  onOpenChange,
}: {
  student: Student;
  onOpenChange: (open: boolean) => void;
}) {
  const today = useToday();
  const schema = useMemo(() => makeSchema(today), [today]);
  const update = useUpdateStudent();
  const form = useForm<Input, unknown, Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      ...namePartsToValues(student),
      gender: student.gender,
      birthDate: student.birthDate,
      phone: student.phone ?? "",
      notes: student.notes ?? "",
      photoAttachmentId: student.photoAttachmentId,
    },
  });
  const blank = (s: string) => (s === "" ? null : s);

  return (
    <FormSheet
      open
      onOpenChange={onOpenChange}
      title="تعديل بيانات الطالب"
      description={student.studentNumber}
      form={form}
      onSubmit={async (v) => {
        await update.mutateAsync({
          id: student.id,
          input: {
            ...nameValuesToParts(v),
            gender: v.gender,
            birthDate: v.birthDate,
            phone: blank(v.phone),
            notes: blank(v.notes),
            photoAttachmentId: v.photoAttachmentId,
          },
        });
        toast.success("تم حفظ بيانات الطالب");
        onOpenChange(false);
      }}
    >
      <NameFields />
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-small font-medium">صورة الطالب</legend>
        <FormPhotoField />
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="gender"
          label="الجنس"
          required
          render={({ field, a11y }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(genderLabels).map(([v, label]) => (
                  <SelectItem key={v} value={v}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        <FormField
          control={form.control}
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
        control={form.control}
        name="phone"
        label="هاتف الطالب"
        render={({ field, a11y }) => (
          <PhoneInput {...field} {...a11y} className="sm:max-w-64" />
        )}
      />
      <FormField
        control={form.control}
        name="notes"
        label="ملاحظات عامة"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={3} />}
      />
    </FormSheet>
  );
}
