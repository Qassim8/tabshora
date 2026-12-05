import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Textarea } from "@/components/ui/textarea";
import { useUpdateStudentSensitive } from "@/hooks/queries";
import type { Id, StudentSensitive } from "@/shared/schemas";

type Values = {
  healthNotes: string;
  allergies: string;
  privateNotes: string;
};

type EditSensitiveSheetProps = {
  studentId: Id;
  current: StudentSensitive | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Health and private notes: only reachable for `student_sensitive:update`. */
export function EditSensitiveSheet({
  studentId,
  current,
  open,
  onOpenChange,
}: EditSensitiveSheetProps) {
  const update = useUpdateStudentSensitive();
  const form = useForm<Values>({
    defaultValues: {
      healthNotes: current?.healthNotes ?? "",
      allergies: current?.allergies ?? "",
      privateNotes: current?.privateNotes ?? "",
    },
  });
  const blank = (s: string) => (s.trim() === "" ? null : s.trim());

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="تعديل البيانات الحساسة"
      form={form}
      onSubmit={async (v) => {
        await update.mutateAsync({
          id: studentId,
          input: {
            healthNotes: blank(v.healthNotes),
            allergies: blank(v.allergies),
            privateNotes: blank(v.privateNotes),
          },
        });
        toast.success("تم حفظ البيانات الحساسة");
        onOpenChange(false);
      }}
    >
      <Notice tone="info">
        هذه البيانات تظهر لمن لديه صلاحية البيانات الحساسة فقط. يسجّل النظام أنك
        عدّلتها دون تخزين نصها في سجل التدقيق.
      </Notice>
      <FormField
        control={form.control}
        name="healthNotes"
        label="الحالة الصحية"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={3} />}
      />
      <FormField
        control={form.control}
        name="allergies"
        label="الحساسية"
        render={({ field, a11y }) => <Input {...field} {...a11y} />}
      />
      <FormField
        control={form.control}
        name="privateNotes"
        label="ملاحظات خاصة"
        render={({ field, a11y }) => <Textarea {...field} {...a11y} rows={3} />}
      />
    </FormSheet>
  );
}
