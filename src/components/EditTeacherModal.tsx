import type { TeacherFormValues } from "@/shared/types/forms";
import { EditTeacherForm } from "./TeacherForms";
import Modal from "./Modal";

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
    <Modal
      open={open}
      title="تعديل بيانات المعلم"
      subtitle="قم بتحديث المعلومات الشخصية والمهنية"
      onClose={onClose}
    >
      <EditTeacherForm initialValues={initialValues} onSubmit={onSubmit} />
    </Modal>
  );
};

export default EditTeacherModal;
