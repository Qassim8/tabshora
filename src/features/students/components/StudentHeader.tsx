import type { ReactNode } from "react";
import { AlertTriangleIcon, PencilIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Badge } from "@/components/ui/badge";
import { useStudentSensitive } from "@/hooks/queries";
import { StatusBadge } from "@/components/ui/status-badge";
import { WriteButton } from "@/components/ui/write-button";
import type { StudentDetail } from "@/shared/schemas";
import { PersonAvatar } from "./PersonAvatar";

type StudentHeaderProps = {
  detail: StudentDetail;
  academicYearId: string | null;
  canEdit: boolean;
  onEdit: () => void;
  /** Lifecycle buttons (transfer, withdrawal, re-enrollment). */
  actions?: ReactNode;
};

/** Name, number, status and where the student is placed in the selected year. */
export function StudentHeader({
  detail,
  academicYearId,
  canEdit,
  onEdit,
  actions,
}: StudentHeaderProps) {
  const { student, enrollments } = detail;
  const branchId =
    enrollments.find((e) => e.academicYearId === academicYearId)?.branchId ??
    enrollments[0]?.branchId ??
    null;
  const canSeeSensitive = usePermission("view", "student_sensitive", {
    branchId,
  });
  const sensitive = useStudentSensitive(student.id, canSeeSensitive);
  const hasPickupRestrictions =
    (sensitive.data?.pickupRestrictions.length ?? 0) > 0;
  const hasAllergies = Boolean(sensitive.data?.allergies);
  // After a transfer the year has two enrollments: the open one first.
  const inYear = enrollments.filter((e) => e.academicYearId === academicYearId);
  const current =
    inYear.find((e) => e.status === "active") ?? inYear[0] ?? null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5">
      <div className="flex min-w-0 items-center gap-4">
        <PersonAvatar
          name={student.fullName}
          photoAttachmentId={student.photoAttachmentId}
          size="lg"
          className="size-16 text-title"
        />
        <div className="grid min-w-0 gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-h2 font-semibold">{student.fullName}</h2>
            <StatusBadge kind="student" status={student.status} />
            {hasPickupRestrictions && (
              <Badge variant="warning">
                <AlertTriangleIcon />
                قيود استلام
              </Badge>
            )}
            {hasAllergies && (
              <Badge variant="warning">
                <AlertTriangleIcon />
                حساسية
              </Badge>
            )}
          </div>
          <p className="text-small text-muted-foreground">
            رقم الطالب <span className="tabular">{student.studentNumber}</span>
          </p>
          <p className="text-small">
            {current ? (
              <>
                {current.branchName} · {current.gradeName} -{" "}
                {current.sectionName}
                <span className="text-muted-foreground">
                  {" "}
                  ({current.academicYearName})
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">
                غير مسجل في العام الدراسي المحدد
              </span>
            )}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {canEdit && (
          <WriteButton variant="outline" onClick={onEdit}>
            <PencilIcon />
            تعديل البيانات
          </WriteButton>
        )}
        {actions}
      </div>
    </div>
  );
}
