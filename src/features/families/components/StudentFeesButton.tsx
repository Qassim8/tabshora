import { useState } from "react";
import { WriteButton } from "@/components/ui/write-button";
import { usePermission } from "@/auth/usePermission";
import { useModule } from "@/hooks/useModule";
import type { Enrollment } from "@/shared/schemas";
import { StudentFeesSheet } from "./StudentFeesSheet";

/** Opens the fees sheet for the student's enrollment, for who may set fees. */
export function StudentFeesButton({
  enrollment,
  hasFees,
}: {
  enrollment: Enrollment;
  hasFees: boolean;
}) {
  const [open, setOpen] = useState(false);
  const enabled = useModule("fees");
  const allowed = usePermission("update", "fees", {
    branchId: enrollment.branchId,
  });
  if (!enabled || !allowed || enrollment.status !== "active") return null;
  const label = hasFees ? "تعديل الرسوم" : "تحديد الرسوم";
  return (
    <>
      <WriteButton variant="outline" onClick={() => setOpen(true)}>
        {label}
      </WriteButton>
      {open && (
        <StudentFeesSheet
          studentId={enrollment.studentId}
          title={label}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}
