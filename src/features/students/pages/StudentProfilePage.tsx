import { PageContainer } from "@/components/ui/page-container";
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { usePermission } from "@/auth/usePermission";
import { useModule } from "@/hooks/useModule";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useStudent } from "@/hooks/queries";
import { useAppContext } from "@/stores/appContext";
import { EnrollmentHistoryTab } from "../components/EnrollmentHistoryTab";
import { FinanceTab } from "../components/FinanceTab";
import { IdentityTab } from "../components/IdentityTab";
import { GuardiansTab } from "../components/GuardiansTab";
import { NotesTab } from "../components/NotesTab";
import { OverviewTab } from "../components/OverviewTab";
import { StudentHeader } from "../components/StudentHeader";
import {
  StudentLifecycleActions,
  WithdrawnNotice,
} from "../components/StudentLifecycleActions";
import { EditStudentSheet } from "../forms/EditStudentSheet";

const TABS = [
  "overview",
  "guardians",
  "enrollments",
  "finance",
  "identity",
  "notes",
] as const;
type Tab = (typeof TABS)[number];

export default function StudentProfilePage() {
  const { studentId = null } = useParams();
  const student = useStudent(studentId);
  const academicYearId = useAppContext((s) => s.academicYearId);
  const canUpdate = usePermission("update", "students");
  const feesOn = useModule("fees");
  const canFees = usePermission("view", "fees") && feesOn;
  const identityOn = useModule("identity");
  const canIdentity = usePermission("view", "student_identity") && identityOn;
  const [editing, setEditing] = useState(false);

  // The open tab is in the URL, so a link can point at the guardians tab.
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab: Tab =
    TABS.find(
      (t) =>
        t === requested &&
        (t !== "finance" || canFees) &&
        (t !== "identity" || canIdentity),
    ) ?? "overview";

  return (
    <PageContainer>
      <PageHeader
        title="ملف الطالب"
        breadcrumb={[
          { label: "قائمة الطلاب", to: "/students" },
          { label: student.data?.student.fullName ?? "ملف الطالب" },
        ]}
      />
      <QueryState
        query={student}
        notFound={{ title: "الطالب غير موجود", backTo: "/students" }}
      >
        {(detail) => {
          const inYear = detail.enrollments.filter(
            (e) => e.academicYearId === academicYearId,
          );
          const placement =
            inYear.find((e) => e.status === "active") ??
            inYear[0] ??
            detail.enrollments[0];
          return (
            <>
              <StudentHeader
                detail={detail}
                academicYearId={academicYearId}
                canEdit={canUpdate}
                onEdit={() => setEditing(true)}
                actions={
                  <StudentLifecycleActions
                    detail={detail}
                    academicYearId={academicYearId}
                  />
                }
              />
              <WithdrawnNotice detail={detail} />
              <Tabs
                value={tab}
                onValueChange={(t) =>
                  setParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      if (t === "overview") next.delete("tab");
                      else next.set("tab", t);
                      return next;
                    },
                    { replace: true },
                  )
                }
              >
                <div className="overflow-x-auto">
                  <TabsList variant="line" aria-label="أقسام ملف الطالب">
                    <TabsTrigger value="overview">نظرة عامة</TabsTrigger>
                    <TabsTrigger value="guardians">أولياء الأمور</TabsTrigger>
                    <TabsTrigger value="enrollments">سجل التسجيل</TabsTrigger>
                    {canFees && (
                      <TabsTrigger value="finance">الملخص المالي</TabsTrigger>
                    )}
                    {canIdentity && (
                      <TabsTrigger value="identity">الهوية</TabsTrigger>
                    )}
                    <TabsTrigger value="notes">
                      الملاحظات والمستندات
                    </TabsTrigger>
                  </TabsList>
                </div>
                <TabsContent value="overview">
                  <OverviewTab detail={detail} />
                </TabsContent>
                <TabsContent value="guardians">
                  <GuardiansTab detail={detail} />
                </TabsContent>
                <TabsContent value="enrollments">
                  <EnrollmentHistoryTab detail={detail} />
                </TabsContent>
                {canFees && (
                  <TabsContent value="finance">
                    <FinanceTab
                      studentId={detail.student.id}
                      enrollment={
                        inYear.find((e) => e.status === "active") ?? null
                      }
                    />
                  </TabsContent>
                )}
                {canIdentity && (
                  <TabsContent value="identity">
                    <IdentityTab
                      detail={detail}
                      branchId={placement?.branchId ?? null}
                    />
                  </TabsContent>
                )}
                <TabsContent value="notes">
                  <NotesTab
                    detail={detail}
                    branchId={placement?.branchId ?? null}
                  />
                </TabsContent>
              </Tabs>
            </>
          );
        }}
      </QueryState>
      <EditStudentSheet
        studentId={editing ? studentId : null}
        onOpenChange={setEditing}
      />
    </PageContainer>
  );
}
