import { KeyValueList } from "@/components/ui/key-value-list";
import { PageSection } from "@/components/ui/page-section";
import { PhoneText } from "@/components/ui/phone-text";
import { GuardiansTab } from "./GuardiansTab";
import { useToday } from "@/hooks/useToday";
import { formatDateAr, yearsBetween } from "@/shared/dates";
import { genderLabels } from "@/shared/labels";
import type { StudentDetail } from "@/shared/schemas";

/** The student's own data and their guardians (who pays, who to call). */
export function OverviewTab({ detail }: { detail: StudentDetail }) {
  const { student } = detail;
  const today = useToday();

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <PageSection title="بيانات الطالب">
        <KeyValueList
          items={[
            { label: "الاسم الكامل", value: student.fullName },
            { label: "الجنس", value: genderLabels[student.gender] },
            {
              label: "تاريخ الميلاد",
              value: (
                <>
                  {formatDateAr(student.birthDate)}
                  <span className="text-muted-foreground">
                    {" "}
                    ({yearsBetween(student.birthDate, today)} سنة)
                  </span>
                </>
              ),
            },
            {
              label: "هاتف الطالب",
              value: student.phone ? <PhoneText value={student.phone} /> : null,
            },
            { label: "ملاحظات عامة", value: student.notes, wide: true },
          ]}
        />
      </PageSection>

      <PageSection title="أولياء الأمور">
        <GuardiansTab detail={detail} />
      </PageSection>
    </div>
  );
}
