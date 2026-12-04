import type { StudentFormValues } from "./StudentForms";
import { EditStudentForm } from "./StudentForms";
import { SheetPanel } from "@/components/ui/sheet";

const EditStudentModal = ({
  open,
  onClose,
  onSubmit,
  initialValues,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: StudentFormValues) => void;
  initialValues: StudentFormValues;
}) => {
  return (
    <SheetPanel
      open={open}
      title="تعديل بيانات الطالب"
      description="قم بتحديث المعلومات الأساسية وبيانات الرسوم"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <EditStudentForm initialValues={initialValues} onSubmit={onSubmit} />
    </SheetPanel>
  );
};

export default EditStudentModal;
