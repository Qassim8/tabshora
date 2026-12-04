import { Calendar, dayjsLocalizer } from "react-big-calendar";
import dayjs from "dayjs";

import { LuChevronLeft, LuChevronRight } from "react-icons/lu";

import "react-big-calendar/lib/css/react-big-calendar.css";

const localizer = dayjsLocalizer(dayjs);

// بيانات الحضور
const attendanceData: Record<number, number> = {
  1: 97,
  2: 92,
  3: 81,
  4: 88,
  5: 99,
  6: 84,
  7: 96,
  8: 76,
  9: 90,
};

const DateHeader = ({ date }: { date: Date }) => {
  const attendance = attendanceData[date.getDate()];

  let color = "";

  if (attendance >= 95) color = "bg-green-500";
  else if (attendance >= 85) color = "bg-yellow-400";
  else if (attendance) color = "bg-red-500";

  return (
    <div className="flex flex-col items-center py-1">
      <span className="text-sm font-medium">{date.getDate()}</span>

      {attendance && (
        <div
          className={`
            w-2
            h-2
            rounded-full
            mt-1
            ${color}
          `}
        />
      )}
    </div>
  );
};

const AttendanceCalendar = () => {
  return (
    <div className="card-container p-5">
      <div className="calendar-wrapper h-120">
        <Calendar
          rtl
          localizer={localizer}
          events={[]}
          startAccessor="start"
          endAccessor="end"
          defaultView="month"
          views={["month"]}
          // إخفاء أيام الشهر القادم
          showAllEvents={false}
          // تعريب
          messages={{
            month: "شهر",
            next: "",
            previous: "",
            today: "اليوم",
          }}
          // الأسهم
          components={{
            toolbar: ({ label, onNavigate }) => (
              <div className="flex justify-between items-center mb-5">
                <button
                  onClick={() => onNavigate("PREV")}
                  className="
                  w-10 h-10
                  rounded-xl
                  bg-slate-100
                  flex items-center justify-center
                  hover:bg-blue-100
                  transition
                  "
                >
                  <LuChevronRight size={20} />
                </button>

                <h2 className="font-semibold text-lg">{label}</h2>

                <button
                  onClick={() => onNavigate("NEXT")}
                  className="
                  w-10 h-10
                  rounded-xl
                  bg-slate-100
                  flex items-center justify-center
                  hover:bg-blue-100
                  transition
                  "
                >
                  <LuChevronLeft size={20} />
                </button>
              </div>
            ),

            month: {
              dateHeader: DateHeader,
            },
          }}
        />
      </div>
      <div className="py-5 flex items-center gap-3 font-semibold text-slate-500 text-xs">
        <div className="flex items-center gap-1">
          <div className="h-2 w-2 rounded-full bg-emerald-500"></div>
          <p>+%90</p>
        </div>
        <div className="flex items-center gap-1">
          <div className="h-2 w-2 rounded-full bg-yellow-500"></div>
          <p>+%80</p>
        </div>
        <div className="flex items-center gap-1">
          <div className="h-2 w-2 rounded-full bg-red-500"></div>
          <p>-%79</p>
        </div>
      </div>
    </div>
  );
};

export default AttendanceCalendar;
