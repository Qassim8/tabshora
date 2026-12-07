import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormSheet } from "@/components/ui/form-sheet";
import { Notice } from "@/components/ui/notice";
import { useUpdateStudentSensitive } from "@/hooks/queries";
import type { Id, StudentSensitive } from "@/shared/schemas";
import { SensitiveFields } from "./SensitiveFields";
import {
  sensitiveToValues,
  valuesToSensitive,
  type SensitiveValues,
} from "./sensitiveValues";

type EditSensitiveSheetProps = {
  studentId: Id;
  current: StudentSensitive | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Health information and private notes: only for `student_sensitive:update`. */
export function EditSensitiveSheet({
  studentId,
  current,
  open,
  onOpenChange,
}: EditSensitiveSheetProps) {
  const update = useUpdateStudentSensitive();
  const form = useForm<SensitiveValues>({
    defaultValues: sensitiveToValues(current),
  });

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="تعديل المعلومات الصحية والملاحظات الخاصة"
      size="lg"
      form={form}
      onSubmit={async (v) => {
        await update.mutateAsync({
          id: studentId,
          input: valuesToSensitive(v),
        });
        toast.success("تم حفظ المعلومات الصحية والملاحظات الخاصة");
        onOpenChange(false);
      }}
    >
      <Notice tone="info">
        تظهر فقط للمخولين. يسجّل النظام أنك عدّلتها دون تخزين نصها في سجل
        العمليات.
      </Notice>
      <SensitiveFields />
    </FormSheet>
  );
}
