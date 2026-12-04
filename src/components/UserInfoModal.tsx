import InfoCards from "./InfoCards";
import Modal from "./Modal";

const UserInfoModal = ({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) => {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="معلومات المستخدم"
      subtitle="المستخدم الحالي المسجل دخول"
    >
      <div className="space-y-6">
        <InfoCards
          title="معلومات الحساب"
          items={[
            { label: "الاسم", value: "أ. فاطمة الصادق" },
            { label: "البريد الإلكتروني", value: "fatima@example.com" },
            { label: "الدور", value: "مدير المدرسة" },
          ]}
        />
        <InfoCards
          title="تفاصيل إضافية"
          items={[
            { label: "الهاتف", value: "0501234567" },
            { label: "المدرسة", value: "مدرسة النور الدولية" },
            { label: "الموقع", value: "www.schoolwebsite.com" },
          ]}
        />
      </div>
    </Modal>
  );
};

export default UserInfoModal;
