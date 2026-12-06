import { PageContainer } from "@/components/ui/page-container";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { PencilIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { useCurrencyVisibility } from "@/hooks/useCurrencyVisibility";
import { useModule } from "@/hooks/useModule";
import { Badge } from "@/components/ui/badge";
import { KeyValueList } from "@/components/ui/key-value-list";
import { MoneyText } from "@/components/ui/money-text";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { WriteButton } from "@/components/ui/write-button";
import { useGuardian } from "@/hooks/queries";
import { countryName } from "@/shared/countries";
import {
  documentTypeLabels,
  guardianRelationLabels,
  preferredContactLabels,
} from "@/shared/labels";
import { money } from "@/shared/money";
import { PersonAvatar } from "../components/PersonAvatar";
import { EditGuardianSheet } from "../forms/EditGuardianSheet";

export default function GuardianProfilePage() {
  const { guardianId = null } = useParams();
  const guardian = useGuardian(guardianId);
  const canUpdate = usePermission("update", "guardians");
  const identityOn = useModule("identity");
  const { multi, isVisible } = useCurrencyVisibility();
  const canIdentity = usePermission("view", "student_identity") && identityOn;
  const [editing, setEditing] = useState(false);

  return (
    <PageContainer>
      <PageHeader
        title="ولي الأمر"
        breadcrumb={[
          { label: "أولياء الأمور", to: "/guardians" },
          { label: guardian.data?.guardian.fullName ?? "ولي الأمر" },
        ]}
      />
      <QueryState
        query={guardian}
        notFound={{ title: "ولي الأمر غير موجود", backTo: "/guardians" }}
      >
        {({ guardian: g, children, balances }) => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5">
              <div className="flex items-center gap-4">
                <PersonAvatar
                  name={g.fullName}
                  size="lg"
                  className="size-16 text-title"
                />
                <div className="grid gap-1">
                  <h2 className="text-h2 font-semibold">{g.fullName}</h2>
                  <PhoneText
                    value={g.phone}
                    className="text-muted-foreground"
                  />
                </div>
              </div>
              {canUpdate && (
                <WriteButton variant="outline" onClick={() => setEditing(true)}>
                  <PencilIcon />
                  تعديل البيانات
                </WriteButton>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <PageSection title="بيانات التواصل">
                <KeyValueList
                  items={[
                    { label: "الهاتف", value: <PhoneText value={g.phone} /> },
                    {
                      label: "رقم بديل",
                      value: g.altPhone ? (
                        <PhoneText value={g.altPhone} />
                      ) : null,
                    },
                    {
                      label: "البريد الإلكتروني",
                      value: g.email && <bdi dir="ltr">{g.email}</bdi>,
                    },
                    {
                      label: "وسيلة التواصل المفضلة",
                      value: preferredContactLabels[g.preferredContact],
                    },
                    { label: "العنوان", value: g.address, wide: true },
                  ]}
                />
              </PageSection>

              {canIdentity && (
                <PageSection title="بيانات الهوية">
                  <KeyValueList
                    items={[
                      {
                        label: "الجنسية",
                        value: g.nationality
                          ? countryName(g.nationality)
                          : null,
                      },
                      {
                        label: "نوع الوثيقة",
                        value: g.documentType
                          ? documentTypeLabels[g.documentType]
                          : null,
                      },
                      {
                        label: "رقم الوثيقة",
                        value: g.documentNumber && (
                          <span dir="ltr" className="tabular">
                            {g.documentNumber}
                          </span>
                        ),
                      },
                    ]}
                  />
                </PageSection>
              )}

              {balances !== null && (
                <PageSection
                  title="الوضع المالي"
                  description={
                    multi
                      ? "المتبقي على أبنائه الظاهرين لك، لكل عملة على حدة."
                      : "المتبقي على أبنائه الظاهرين لك."
                  }
                >
                  {balances.filter((b) => isVisible(b.currency)).length ===
                  0 ? (
                    <p className="text-muted-foreground">
                      لا توجد أقساط مفتوحة.
                    </p>
                  ) : (
                    <ul className="grid gap-3">
                      {balances
                        .filter((b) => isVisible(b.currency))
                        .map((b) => (
                          <li
                            key={b.currency}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <span>
                              المتبقي{" "}
                              <MoneyText
                                value={money(b.remainingMinor, b.currency)}
                                className="font-semibold"
                              />
                            </span>
                            {b.overdueMinor > 0 && (
                              <span className="text-destructive">
                                منها متأخر{" "}
                                <MoneyText
                                  value={money(b.overdueMinor, b.currency)}
                                />
                              </span>
                            )}
                          </li>
                        ))}
                    </ul>
                  )}
                </PageSection>
              )}
            </div>

            <PageSection title={`الأبناء (${children.length})`} bare>
              {children.length === 0 ? (
                <EmptyState title="لا يظهر لك أبناء لهذا الولي" />
              ) : (
                <ul className="grid gap-3 md:grid-cols-2">
                  {children.map((c) => (
                    <li
                      key={c.id}
                      className="grid gap-2 rounded-xl border bg-card p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          to={`/students/${c.id}`}
                          className="flex items-center gap-3 rounded-sm font-medium hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          <PersonAvatar name={c.fullName} size="sm" />
                          {c.fullName}
                        </Link>
                        <StatusBadge kind="student" status={c.status} />
                      </div>
                      <p className="text-small text-muted-foreground">
                        <span className="tabular">{c.studentNumber}</span>
                        {c.gradeName && c.sectionName
                          ? ` · ${c.gradeName} - ${c.sectionName}`
                          : ""}
                        {c.branchName ? ` · ${c.branchName}` : ""}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-small">
                        <span>{guardianRelationLabels[c.relation]}</span>
                        {c.isPayer && <Badge>الدافع للرسوم</Badge>}
                        {c.standing && (
                          <StatusBadge kind="standing" status={c.standing} />
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </PageSection>

            <EditGuardianSheet
              key={g.updatedAt}
              guardian={g}
              open={editing}
              onOpenChange={setEditing}
            />
          </>
        )}
      </QueryState>
    </PageContainer>
  );
}
