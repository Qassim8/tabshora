import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { DateInput } from "@/components/ui/date-input";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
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
      fullName: z.string().trim().min(2, "اكتب اسم الطالب الكامل"),
      gender: Gender,
      birthDate: IsoDate.nullable().refine(
        present<IsoDate>(),
        "أدخل تاريخ الميلاد",
      ),
      phone: z.string().trim(),
      notes: z.string().trim(),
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
      fullName: student.fullName,
      gender: student.gender,
      birthDate: student.birthDate,
      phone: student.phone ?? "",
      notes: student.notes ?? "",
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
            fullName: v.fullName,
            gender: v.gender,
            birthDate: v.birthDate,
            phone: blank(v.phone),
            notes: blank(v.notes),
          },
        });
        toast.success("تم حفظ بيانات الطالب");
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="fullName"
        label="اسم الطالب الكامل"
        required
        render={({ field, a11y }) => (
          <Input {...field} {...a11y} autoComplete="off" />
        )}
      />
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
          <Input
            {...field}
            {...a11y}
            dir="ltr"
            inputMode="tel"
            className="text-end sm:max-w-64"
          />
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
