import type { FeeFormValues } from "./FeeForm";
import FeeForm from "./FeeForm";
import { SheetPanel } from "@/components/ui/sheet";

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
    <SheetPanel
      open={open}
      title="إضافة رسوم طالب"
      description="سجل دفعة جديدة أو فاتورة رسوم"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <FeeForm onSubmit={onSubmit} />
    </SheetPanel>
  );
};

export default CreateStudentFeesModal;
