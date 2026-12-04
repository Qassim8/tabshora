import React from "react";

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
    <div className="p-5 bg-white shadow border border-slate-200 rounded-3xl">
      <h2 className="text-lg font-semibold mb-10">الانشطة الحالية</h2>
      <div className="space-y-4">
        {data.map(({ name, month, day, limit }) => (
          <div className="flex items-center gap-3 p-3 rounded-2xl border border-slate-200">
            <div className="w-14 h-14 text-emerald-600 bg-emerald-500/30 rounded-2xl flex flex-col items-center">
              <p>{month}</p>
              <p>{day}</p>
            </div>
            <div>
              <h3>{name}</h3>
              <p className="text-slate-500 text-sm">{limit}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default UpcomingEvents;
