import InfoCards from "./InfoCards";
import Modal from "./Modal";

const StudentInfoModal = ({
  open,
  onClose,
  student,
}: {
  open: boolean;
  onClose: () => void;
  student: {
    name: string;
    className: string;
    gender: string;
    birthDate: string;
    phone: string;
    parentName: string;
    parentPhone: string;
    feesStatus: string;
  };
}) => {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="معلومات الطالب"
      subtitle="تفاصيل الطالب الرئيسية"
    >
      <InfoCards
        title="الطالب"
        items={[
          { label: "الاسم", value: student.name },
          { label: "الصف", value: student.className },
          { label: "الجنس", value: student.gender },
          { label: "تاريخ الميلاد", value: student.birthDate },
          { label: "الهاتف", value: student.phone },
        ]}
      />
      <InfoCards
        title="ولي الأمر"
        items={[
          { label: "الاسم", value: student.parentName },
          { label: "الهاتف", value: student.parentPhone },
          { label: "حالة الرسوم", value: student.feesStatus },
        ]}
      />
    </Modal>
  );
};

export default StudentInfoModal;
