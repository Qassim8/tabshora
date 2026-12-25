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
import { AttendanceTab } from "../components/AttendanceTab";
import { EnrollmentHistoryTab } from "../components/EnrollmentHistoryTab";
import { IdentityTab } from "../components/IdentityTab";
import { NotesTab } from "../components/NotesTab";
import { OverviewTab } from "../components/OverviewTab";
import { StudentFamilyCard } from "../components/StudentFamilyCard";
import { StudentHeader } from "../components/StudentHeader";
import {
  StudentLifecycleActions,
  WithdrawnNotice,
} from "../components/StudentLifecycleActions";
import { EditStudentSheet } from "../forms/EditStudentSheet";

/**
 * Three tabs (DEC-028), and the attendance for whoever sees it (DEC-052); the
 * money is in the card above them.
 */
const TABS = ["overview", "attendance", "history", "more"] as const;
type Tab = (typeof TABS)[number];
/** Older links (?tab=identity …) still land on the right tab. */
const OLD_TABS: Record<string, Tab> = {
  guardians: "overview",
  finance: "overview",
  enrollments: "history",
  identity: "more",
  notes: "more",
};

export default function StudentProfilePage() {
  const { studentId = null } = useParams();
  const student = useStudent(studentId);
  const academicYearId = useAppContext((s) => s.academicYearId);
  const canUpdate = usePermission("update", "students");
  const feesOn = useModule("fees");
  const canFees = usePermission("view", "fees") && feesOn;
  const identityOn = useModule("identity");
  const canIdentity = usePermission("view", "student_identity") && identityOn;
  const attendanceOn = useModule("attendance");
  const canAttendance = usePermission("view", "attendance") && attendanceOn;
  const [editing, setEditing] = useState(false);

  // The open tab is in the URL, so a link can point at the guardians tab.
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab: Tab =
    TABS.find(
      (t) => t === requested && (t !== "attendance" || canAttendance),
    ) ??
    (requested ? OLD_TABS[requested] : undefined) ??
    "overview";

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
              {canFees && (
                <StudentFamilyCard
                  studentId={detail.student.id}
                  enrollment={inYear.find((e) => e.status === "active") ?? null}
                />
              )}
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
                <div className="overflow-x-auto overflow-y-hidden pb-1.5">
                  <TabsList variant="line" aria-label="أقسام ملف الطالب">
                    <TabsTrigger value="overview">نظرة عامة</TabsTrigger>
                    {canAttendance && (
                      <TabsTrigger value="attendance">الحضور</TabsTrigger>
                    )}
                    <TabsTrigger value="history">السجل الدراسي</TabsTrigger>
                    <TabsTrigger value="more">معلومات إضافية</TabsTrigger>
                  </TabsList>
                </div>
                <TabsContent value="overview">
                  <OverviewTab detail={detail} />
                </TabsContent>
                {canAttendance && (
                  <TabsContent value="attendance">
                    <AttendanceTab
                      key={academicYearId}
                      studentId={detail.student.id}
                    />
                  </TabsContent>
                )}
                <TabsContent value="history">
                  <EnrollmentHistoryTab detail={detail} />
                </TabsContent>
                <TabsContent value="more" className="grid gap-6">
                  {canIdentity && (
                    <IdentityTab
                      detail={detail}
                      branchId={placement?.branchId ?? null}
                    />
                  )}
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
