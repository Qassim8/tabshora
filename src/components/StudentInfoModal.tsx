import InfoCards from "./InfoCards";
import { SheetPanel } from "@/components/ui/sheet";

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
    <SheetPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="معلومات الطالب"
      description="تفاصيل الطالب الرئيسية"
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
    </SheetPanel>
  );
};

export default StudentInfoModal;
