import { PageHeader } from "@/components/ui/page-header";
import AttendanceCalendar from "../components/AttendanceCalendar";
import AttendanceProgress from "../components/AttendanceProgress";

const Attendance = () => {
  return (
    <div className="grid gap-6 p-4 sm:p-6 lg:p-8">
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
    </div>
  );
};

export default Attendance;
