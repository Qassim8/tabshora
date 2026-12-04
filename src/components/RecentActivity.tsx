import React from "react";

const RecentActivity = () => {
  const data = [
    { name: "محمد عمر اضاف صف جديد", time: "قبل 25د" },
    { name: "فاطمة علي دفعية جديدة لطالب", time: "قبل 4 ساعات" },
    { name: "آمال كباشي حددت مواعيد الامتحانات", time: "قبل 50د" },
    { name: "محمد عمر اضاف طالب جديد", time: "قبل ساعتان" },
    { name: "محمد عمر اضاف بيانات معلم", time: "قبل 15د" },
  ];
  return (
    <div className="p-5 bg-white shadow border border-slate-200 rounded-3xl">
      <h2 className="text-lg font-semibold mb-10">الانشطة الحالية</h2>
      <div className="space-y-2">
        {data.map(({ name, time }, id) => (
          <div
            className={`flex items-center gap-3 ${id !== data.length - 1 && "border-b"} border-b-slate-200 py-3`}
          >
            <div className="w-12 h-12 text-orange-500 bg-orange-400/30 rounded-2xl flex justify-center items-center">
              {name.charAt(0)}
            </div>
            <div>
              <h3>{name}</h3>
              <p className="text-slate-500 text-sm">{time}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default RecentActivity;
