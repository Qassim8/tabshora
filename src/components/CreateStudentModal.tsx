import type { StudentFormValues } from "./StudentForms";
import { SheetPanel } from "@/components/ui/sheet";
import { CreateStudentForm } from "./StudentForms";

const CreateStudentModal = ({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: StudentFormValues) => void;
}) => {
  return (
    <SheetPanel
      open={open}
      title="إضافة طالب جديد"
      description="املأ بيانات الطالب، ولي الأمر، ورسوم التسجيل"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <CreateStudentForm onSubmit={onSubmit} />
    </SheetPanel>
  );
};

export default CreateStudentModal;
