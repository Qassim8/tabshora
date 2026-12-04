type ClassAttendance = {
  title: string;
  present: number;
  absent: number;
  percent: number;
};

const AttendanceProgress = ({ percent = 95 }: { percent?: number }) => {
  const date: Date = new Date();
  const formattedDate = `${date.toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "long",
    day: "numeric",
  })} · ${date.toLocaleDateString("ar-EG", {
    weekday: "long",
  })}`;

  const classAttendanceData: ClassAttendance[] = [
    {
      title: "الصف الأول - أ",
      present: 28,
      absent: 2,
      percent: 93,
    },
    {
      title: "الصف الأول - ب",
      present: 25,
      absent: 5,
      percent: 83,
    },
    {
      title: "الصف الثاني - أ",
      present: 31,
      absent: 1,
      percent: 97,
    },
    {
      title: "الصف الثاني - ب",
      present: 29,
      absent: 3,
      percent: 91,
    },
    {
      title: "الصف الثالث - أ",
      present: 27,
      absent: 4,
      percent: 87,
    },
    {
      title: "الصف الثالث - ب",
      present: 23,
      absent: 7,
      percent: 76,
    },
    {
      title: "الصف الرابع - أ",
      present: 30,
      absent: 2,
      percent: 94,
    },
    {
      title: "الصف الخامس - أ",
      present: 24,
      absent: 6,
      percent: 80,
    },
  ];

  return (
    <div className="card-container p-5!">
      <div className="border-b border-b-slate-100 pb-5">
        <h2 className="text-2xl font-bold">نسبة الحضور لليوم</h2>
        <p className="text-sm text-slate-500">{formattedDate}</p>
      </div>
      {/* Percent */}
      <div className="my-5 flex flex-col gap-5 rounded-xl bg-slate-100/90 p-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-500">نسبة الحضور</h3>
          <p
            className={`font-semibold ${percent >= 90 ? "text-emerald-500" : percent >= 80 && percent < 90 ? "text-yellow-500" : percent <= 79 ? "text-red-500" : ""}`}
          >
            {percent}%
          </p>
        </div>
        <div className="relative z-0 h-2 w-full rounded-2xl bg-slate-200">
          <div
            style={{ width: `${percent}%` }}
            className={`absolute top-0 right-0 z-10 h-full rounded-2xl ${percent >= 90 ? "bg-emerald-500" : percent >= 80 && percent < 90 ? "bg-yellow-500" : percent <= 79 ? "bg-red-500" : ""}`}
          ></div>
        </div>
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-500">الحضور: 180</h3>
          <h3 className="text-xs font-semibold text-slate-500">الغياب: 3</h3>
        </div>
      </div>
      {/* Classes */}
      <div className="space-y-2 py-5">
        {classAttendanceData.map(({ title, present, absent, percent }) => (
          <div
            key={title}
            className="flex items-center justify-between rounded-2xl border border-slate-200 p-3"
          >
            <h3 className="grow text-sm font-semibold">{title}</h3>
            <div className="flex items-center gap-5 text-xs">
              <div className="flex items-center text-slate-500">
                <span>{present + absent - absent}</span>
                <span>/</span>
                <span>{present + absent}</span>
              </div>
              <p
                className={`font-medium ${percent >= 90 ? "text-emerald-500" : percent >= 80 && percent < 90 ? "text-yellow-500" : percent <= 79 ? "text-red-500" : ""}`}
              >
                {percent}%
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default AttendanceProgress;
