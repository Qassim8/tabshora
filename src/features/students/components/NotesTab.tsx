import { useState } from "react";
import { FileTextIcon, PencilIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { KeyValueList } from "@/components/ui/key-value-list";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { WriteButton } from "@/components/ui/write-button";
import { useStudentSensitive } from "@/hooks/queries";
import type { StudentDetail } from "@/shared/schemas";
import { EditSensitiveSheet } from "../forms/EditSensitiveSheet";

/** General notes, the sensitive notes for those allowed, and documents. */
export function NotesTab({
  detail,
  branchId,
}: {
  detail: StudentDetail;
  /** The student's branch, for the permission check. */
  branchId: string | null;
}) {
  const { student } = detail;
  const scope = { branchId };
  const canView = usePermission("view", "student_sensitive", scope);
  const canEdit = usePermission("update", "student_sensitive", scope);
  const sensitive = useStudentSensitive(student.id, canView);
  const [editing, setEditing] = useState(false);

  return (
    <div className="grid gap-4">
      <PageSection title="ملاحظات عامة">
        {student.notes ? (
          <p className="whitespace-pre-line">{student.notes}</p>
        ) : (
          <p className="text-muted-foreground">لا توجد ملاحظات.</p>
        )}
      </PageSection>

      {canView && (
        <PageSection
          title="معلومات صحية وملاحظات خاصة"
          description="تظهر فقط للمخولين. مثل: حساسية، مرض مزمن، أدوية، قيود استلام الطالب."
          actions={
            canEdit && (
              <WriteButton
                variant="outline"
                size="sm"
                onClick={() => setEditing(true)}
              >
                <PencilIcon />
                تعديل
              </WriteButton>
            )
          }
        >
          <QueryState query={sensitive}>
            {(s) =>
              s === null ? (
                <p className="text-muted-foreground">لا توجد بيانات مسجلة.</p>
              ) : (
                <KeyValueList
                  items={[
                    { label: "الحساسية", value: s.allergies },
                    { label: "الأمراض المزمنة", value: s.chronicConditions },
                    { label: "الأدوية", value: s.medications, wide: true },
                    {
                      label: "قيود استلام الطالب",
                      wide: true,
                      value:
                        s.pickupRestrictions.length === 0 ? null : (
                          <ul className="grid gap-1">
                            {s.pickupRestrictions.map((r) => (
                              <li key={`${r.personName}-${r.reason}`}>
                                <span className="font-medium">
                                  {r.personName}
                                </span>
                                <span className="text-muted-foreground">
                                  {" — "}
                                  {r.reason}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ),
                    },
                    { label: "ملاحظات أخرى", value: s.otherNotes, wide: true },
                  ]}
                />
              )
            }
          </QueryState>
          {canEdit && sensitive.isSuccess && editing && (
            <EditSensitiveSheet
              studentId={student.id}
              current={sensitive.data}
              open
              onOpenChange={setEditing}
            />
          )}
        </PageSection>
      )}

      <PageSection title="المستندات">
        <EmptyState
          icon={<FileTextIcon />}
          title="رفع المستندات غير متاح بعد"
          description="سيُضاف رفع الوثائق (شهادة الميلاد، الهوية…) مع خدمة التخزين."
        />
      </PageSection>
    </div>
  );
}
