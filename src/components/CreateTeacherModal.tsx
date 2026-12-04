import type { TeacherFormValues } from "@/shared/types/forms";
import { CreateTeacherForm } from "./TeacherForms";
import Modal from "./Modal";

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
    <Modal
      open={open}
      title="إضافة معلم جديد"
      subtitle="املأ بياناته الشخصية ومعلومات وظيفته"
      onClose={onClose}
    >
      <CreateTeacherForm onSubmit={onSubmit} />
    </Modal>
  );
};

export default CreateTeacherModal;
