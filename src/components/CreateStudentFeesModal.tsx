import type { FeeFormValues } from "@/shared/types/forms";
import FeeForm from "./FeeForm";
import Modal from "./Modal";

const CreateStudentFeesModal = ({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: FeeFormValues) => void;
}) => {
  return (
    <Modal
      open={open}
      title="إضافة رسوم طالب"
      subtitle="سجل دفعة جديدة أو فاتورة رسوم"
      onClose={onClose}
    >
      <FeeForm onSubmit={onSubmit} />
    </Modal>
  );
};

export default CreateStudentFeesModal;
