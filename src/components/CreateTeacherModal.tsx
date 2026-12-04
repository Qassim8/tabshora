import type { TeacherFormValues } from "./TeacherForms";
import { CreateTeacherForm } from "./TeacherForms";
import { SheetPanel } from "@/components/ui/sheet";

const CreateTeacherModal = ({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: TeacherFormValues) => void;
}) => {
  return (
    <SheetPanel
      open={open}
      title="إضافة معلم جديد"
      description="املأ بياناته الشخصية ومعلومات وظيفته"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <CreateTeacherForm onSubmit={onSubmit} />
    </SheetPanel>
  );
};

export default CreateTeacherModal;
