const UpcomingEvents = () => {
  const data = [
    {
      name: "اليوم العالمي للمرأة",
      month: "يون",
      day: "10",
      limit: "11:00 - 2:00",
    },
    { name: "يوم ترفيهي", month: "يون", day: "18", limit: "يوم مفتوح" },
    {
      name: "بداية امتحانات الفصل الاول",
      month: "يول",
      day: "5",
      limit: "8:00 - 12:00",
    },
    {
      name: "بداية اجازة الخريف",
      month: "اغس",
      day: "24",
      limit: "طوال اليوم",
    },
  ];
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow">
      <h2 className="mb-10 text-lg font-semibold">الانشطة الحالية</h2>
      <div className="space-y-4">
        {data.map(({ name, month, day, limit }) => (
          <div
            key={name}
            className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3"
          >
            <div className="flex h-14 w-14 flex-col items-center rounded-2xl bg-emerald-500/30 text-emerald-600">
              <p>{month}</p>
              <p>{day}</p>
            </div>
            <div>
              <h3>{name}</h3>
              <p className="text-sm text-slate-500">{limit}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default UpcomingEvents;
