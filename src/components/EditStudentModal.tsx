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
  onSubmit: (values: any) => void;
  initialValues: any;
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
