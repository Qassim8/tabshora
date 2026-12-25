import type { ReactNode } from "react";
import { QuickActionsBar } from "@/app/QuickActionsBar";
import { useGrants } from "@/auth/usePermission";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { FamilySearch } from "@/features/families/components/FamilySearch";
import { SetupChecklistCard } from "@/features/setup/components/SetupChecklistCard";
import { useMe } from "@/hooks/queries";
import { homeProfile, type HomeProfile } from "@/shared/dashboard";
import { can } from "@/shared/permissions";
import { useAppContext } from "@/stores/appContext";
import { ActivityBlock } from "../components/ActivityBlock";
import {
  AttendanceCharts,
  AttendanceTiles,
  FollowUpNotice,
  WaitingSections,
} from "../components/AttendanceBlocks";
import {
  CanteenBlock,
  FinanceCharts,
  FinanceTiles,
  LateFamilies,
  ManagementCharts,
  ManagementTiles,
} from "../components/MoneyBlocks";
import {
  MovementTiles,
  NewStudentsTile,
  StudentCharts,
  StudentsTile,
} from "../components/StudentBlocks";
import { Pair, Tiles } from "../components/parts";
import { useSees } from "../components/useSees";

const descriptions: Record<HomeProfile, string> = {
  management: "إيرادات المدرسة وأرباحها وطلابها في صفحة واحدة.",
  finance: "التحصيل والمتأخرات والمصروفات حتى اليوم.",
  students: "أعداد الطلاب والحضور والغياب.",
  attendance: "حضور شعبك وغيابها.",
  basic: "ابدأ من الإجراءات أدناه.",
};

/**
 * «الرئيسية» (DEC-051): each user gets the figures of their own work, by what
 * they may do (`homeProfile`), never by the role's name. A block asks for its
 * own figures, so a slow or refused one leaves the rest on screen.
 */
export default function HomePage() {
  const me = useMe();
  const grants = useGrants();
  const hasYear = useAppContext((s) => s.academicYearId !== null);
  const seesFees = useSees("fees", "fees");
  const seesMoney = useSees("reports", "fees");
  const seesStudents = useSees("students", "core") && hasYear;
  const seesAttendance = useSees("attendance", "attendance") && hasYear;

  const name = me.data?.user.fullName;
  const profile = homeProfile(grants);
  const keepsStudents = can(grants, "update", "students");
  const tools = (
    <>
      {hasYear && seesFees && <FamilySearch />}
      <QuickActionsBar />
    </>
  );
  const late = hasYear && <LateFamilies />;

  const homes: Record<HomeProfile, () => ReactNode> = {
    management: () => (
      <>
        {seesMoney ? (
          <ManagementTiles students={seesStudents && <StudentsTile />} />
        ) : (
          seesStudents && (
            <Tiles label="أرقام الطلاب">
              <StudentsTile />
              <MovementTiles />
            </Tiles>
          )
        )}
        {tools}
        {seesMoney && <ManagementCharts />}
        {seesAttendance && <FollowUpNotice />}
        {seesAttendance && (
          <Tiles label="الحضور">
            <AttendanceTiles />
            {seesMoney && seesStudents && <MovementTiles />}
          </Tiles>
        )}
        {seesStudents && <StudentCharts />}
        <CanteenBlock />
        <Pair>
          {late}
          <ActivityBlock />
        </Pair>
      </>
    ),
    finance: () => (
      <>
        {tools}
        {seesMoney && <FinanceTiles />}
        {seesMoney && <FinanceCharts />}
        {seesStudents && keepsStudents && (
          <>
            <Tiles label="أرقام الطلاب">
              <StudentsTile />
              <MovementTiles />
            </Tiles>
            <StudentCharts />
          </>
        )}
        <CanteenBlock />
        <Pair>
          {late}
          <ActivityBlock />
        </Pair>
      </>
    ),
    students: () => (
      <>
        {tools}
        {seesStudents && (
          <Tiles label="أرقام الطلاب والحضور">
            <StudentsTile />
            {seesAttendance && <AttendanceTiles />}
            <NewStudentsTile withLeavers />
          </Tiles>
        )}
        {seesAttendance && <WaitingSections />}
        {seesAttendance && <FollowUpNotice />}
        {seesAttendance && <AttendanceCharts />}
        {seesStudents && <StudentCharts />}
        <ActivityBlock />
      </>
    ),
    attendance: () => (
      <>
        {seesAttendance && <WaitingSections />}
        {tools}
        {seesAttendance && (
          <>
            <Tiles label="أرقام الحضور">
              <AttendanceTiles />
              {seesStudents && <StudentsTile />}
            </Tiles>
            <AttendanceCharts />
          </>
        )}
      </>
    ),
    basic: () => tools,
  };

  return (
    <PageContainer>
      <PageHeader
        title={`مرحباً${name ? `، ${name}` : ""}`}
        description={descriptions[profile]}
      />
      <SetupChecklistCard />
      {me.data && homes[profile]()}
    </PageContainer>
  );
}
