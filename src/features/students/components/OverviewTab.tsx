import { KeyValueList } from "@/components/ui/key-value-list";
import { PageSection } from "@/components/ui/page-section";
import { PhoneText } from "@/components/ui/phone-text";
import { useToday } from "@/hooks/useToday";
import { formatDateAr, yearsBetween } from "@/shared/dates";
import { genderLabels, guardianRelationLabels } from "@/shared/labels";
import type { StudentDetail } from "@/shared/schemas";

/** The student's own data and who to call. */
export function OverviewTab({ detail }: { detail: StudentDetail }) {
  const { student, guardians } = detail;
  const today = useToday();
  const payer = guardians.find((g) => g.link.isPayer);
  const contact = guardians.find((g) => g.link.isPrimaryContact) ?? payer;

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

      <PageSection title="التواصل والدفع">
        {guardians.length === 0 ? (
          <p className="text-muted-foreground">لا يوجد ولي أمر مسجل.</p>
        ) : (
          <KeyValueList
            columns={1}
            items={[
              {
                label: "الدافع للرسوم",
                value: payer && (
                  <span className="grid">
                    <span>
                      {payer.guardian.fullName}{" "}
                      <span className="text-muted-foreground">
                        ({guardianRelationLabels[payer.link.relation]})
                      </span>
                    </span>
                    <PhoneText value={payer.guardian.phone} />
                  </span>
                ),
              },
              {
                label: "جهة الاتصال الأساسية",
                value: contact && (
                  <span className="grid">
                    <span>{contact.guardian.fullName}</span>
                    <PhoneText value={contact.guardian.phone} />
                  </span>
                ),
              },
              {
                label: "الإخوة",
                value:
                  guardians
                    .flatMap((g) => g.otherChildren)
                    .filter(
                      (c, i, all) => all.findIndex((x) => x.id === c.id) === i,
                    )
                    .map((c) => c.fullName)
                    .join("، ") || null,
              },
            ]}
          />
        )}
      </PageSection>
    </div>
  );
}
