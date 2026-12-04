import Title from "../components/Title";
import AttendanceCalendar from "../components/AttendanceCalendar";
import AttendanceProgress from "../components/AttendanceProgress";

const Attendance = () => {
  return (
    <main className="container">
      <Title
        title="الحضور"
        desc="تتبع نسبة حضور الطلاب في كل صف"
        page="قائمة"
      />
      <div className="grid gap-5 py-10 md:grid-cols-3">
        <div className="col-span-2">
          <AttendanceCalendar />
        </div>
        <div>
          <AttendanceProgress />
        </div>
      </div>
    </main>
  );
};

export default Attendance;
