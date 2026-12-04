import Title from "../components/Title";
import AttendanceCalendar from "../components/AttendanceCalender";
import AttendanceProgress from "../components/AttendanceProgress";

const Attendance = () => {
  return (
    <main className="container">
      <Title
        title="الحضور"
        desc="تتبع نسبة حضور الطلاب في كل صف"
        page="قائمة"
      />
      <div className="py-10 grid md:grid-cols-3 gap-5">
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
