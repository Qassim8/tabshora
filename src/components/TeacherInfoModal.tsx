import InfoCards from "./InfoCards";
import Modal from "./Modal";

const TeacherInfoModal = ({
  open,
  onClose,
  teacher,
}: {
  open: boolean;
  onClose: () => void;
  teacher: {
    name: string;
    email: string;
    phone: string;
    specialist: string;
    joined: string;
    experience: string;
  };
}) => {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="معلومات المعلم"
      subtitle="تفاصيل المعلم الرئيسية"
    >
      <InfoCards
        title="المعلّم"
        items={[
          { label: "الاسم", value: teacher.name },
          { label: "البريد الإلكتروني", value: teacher.email },
          { label: "الهاتف", value: teacher.phone },
          { label: "التخصص", value: teacher.specialist },
          { label: "تاريخ الانضمام", value: teacher.joined },
          { label: "سنوات الخبرة", value: teacher.experience },
        ]}
      />
    </Modal>
  );
};

export default TeacherInfoModal;
