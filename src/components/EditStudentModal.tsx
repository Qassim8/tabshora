import type { StudentFormValues } from "@/shared/types/forms";
import { EditStudentForm } from "./StudentForms";
import Modal from "./Modal";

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
    <Modal
      open={open}
      title="تعديل بيانات الطالب"
      subtitle="قم بتحديث المعلومات الأساسية وبيانات الرسوم"
      onClose={onClose}
    >
      <EditStudentForm initialValues={initialValues} onSubmit={onSubmit} />
    </Modal>
  );
};

export default EditStudentModal;
