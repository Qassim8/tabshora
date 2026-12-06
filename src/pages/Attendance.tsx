import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import AttendanceCalendar from "../components/AttendanceCalendar";
import AttendanceProgress from "../components/AttendanceProgress";

const Attendance = () => {
  return (
    <PageContainer>
      <PageHeader
        title="الحضور"
        description="نسبة حضور الطلاب في كل صف، يوماً بيوم."
      />
      <div className="grid gap-5 md:grid-cols-3">
        <div className="col-span-2">
          <AttendanceCalendar />
        </div>
        <div>
          <AttendanceProgress />
        </div>
      </div>
    </PageContainer>
  );
};

export default Attendance;
