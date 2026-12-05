import { useState } from "react";
import { PencilIcon } from "lucide-react";
import { KeyValueList } from "@/components/ui/key-value-list";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { WriteButton } from "@/components/ui/write-button";
import { usePermission } from "@/auth/usePermission";
import { useStudentIdentity } from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { formatDateAr } from "@/shared/dates";
import { countryName } from "@/shared/countries";
import { expiryState, identityCompleteness } from "@/shared/identity";
import { documentTypeLabels, identityFieldLabels } from "@/shared/labels";
import type { StudentDetail } from "@/shared/schemas";
import { IdentitySheet } from "../forms/IdentitySheet";
import { CompletenessMeter, ExpiryBadge } from "./IdentityBits";
import { PlatformStatusSection } from "./PlatformStatusSection";

/** Identity data and how complete it is. Only for `student_identity:view`. */
export function IdentityTab({
  detail,
  branchId,
}: {
  detail: StudentDetail;
  branchId: string | null;
}) {
  const { student } = detail;
  const canEdit = usePermission("update", "student_identity", { branchId });
  const identity = useStudentIdentity(student.id, true);
  const today = useToday();
  const [editing, setEditing] = useState(false);
  const dateOrNull = (d: string | null) => (d ? formatDateAr(d) : null);

  return (
    <div className="grid gap-6">
      <PageSection
        title="بيانات الهوية"
        description="تظهر للمخولين فقط. تُستخدم في التسجيل بالمنصات الحكومية."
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
        <QueryState query={identity}>
          {(row) => {
            const c = identityCompleteness(
              row,
              student.photoAttachmentId !== null,
            );
            const expiry = expiryState(row?.expiryDate ?? null, today);
            return (
              <div className="grid gap-5">
                <div className="grid gap-2">
                  <CompletenessMeter filled={c.filled} total={c.total} />
                  {c.missing.length > 0 && (
                    <p className="text-small text-muted-foreground">
                      ينقص:{" "}
                      {c.missing.map((f) => identityFieldLabels[f]).join("، ")}
                    </p>
                  )}
                </div>
                <KeyValueList
                  items={[
                    {
                      label: "الجنسية",
                      value: row?.nationality
                        ? countryName(row.nationality)
                        : null,
                    },
                    {
                      label: "نوع الوثيقة",
                      value: row?.documentType
                        ? documentTypeLabels[row.documentType]
                        : null,
                    },
                    {
                      label: "رقم الوثيقة",
                      value: row?.documentNumber ? (
                        <span dir="ltr" className="tabular">
                          {row.documentNumber}
                        </span>
                      ) : null,
                    },
                    { label: "مكان الإصدار", value: row?.issuePlace },
                    {
                      label: "تاريخ الإصدار",
                      value: dateOrNull(row?.issueDate ?? null),
                    },
                    {
                      label: "تاريخ الانتهاء",
                      value: row?.expiryDate ? (
                        <span className="flex flex-wrap items-center gap-2">
                          {dateOrNull(row.expiryDate)}
                          <ExpiryBadge
                            state={expiry.state}
                            daysLeft={expiry.daysLeft}
                          />
                        </span>
                      ) : null,
                    },
                    { label: "مكان الميلاد", value: row?.placeOfBirth },
                    { label: "اسم الأم", value: row?.motherFullName },
                  ]}
                />
              </div>
            );
          }}
        </QueryState>
        {canEdit && (
          <IdentitySheet
            studentId={editing ? student.id : null}
            onOpenChange={setEditing}
          />
        )}
      </PageSection>
      <PlatformStatusSection studentId={student.id} branchId={branchId} />
    </div>
  );
}
