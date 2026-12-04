import type { StudentFormValues } from "@/shared/types/forms";
import Modal from "./Modal";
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
    <Modal
      open={open}
      title="إضافة طالب جديد"
      subtitle="املأ بيانات الطالب، ولي الأمر، ورسوم التسجيل"
      onClose={onClose}
    >
      <CreateStudentForm onSubmit={onSubmit} />
    </Modal>
  );
};

export default CreateStudentModal;
