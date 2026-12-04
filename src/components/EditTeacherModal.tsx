import type { TeacherFormValues } from "./TeacherForms";
import { EditTeacherForm } from "./TeacherForms";
import { SheetPanel } from "@/components/ui/sheet";

const EditTeacherModal = ({
  open,
  onClose,
  onSubmit,
  initialValues,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: TeacherFormValues) => void;
  initialValues: TeacherFormValues;
}) => {
  return (
    <SheetPanel
      open={open}
      title="تعديل بيانات المعلم"
      description="قم بتحديث المعلومات الشخصية والمهنية"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <EditTeacherForm initialValues={initialValues} onSubmit={onSubmit} />
    </SheetPanel>
  );
};

export default EditTeacherModal;
