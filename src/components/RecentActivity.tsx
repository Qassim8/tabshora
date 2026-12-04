const RecentActivity = () => {
  const data = [
    { name: "محمد عمر اضاف صف جديد", time: "قبل 25د" },
    { name: "فاطمة علي دفعية جديدة لطالب", time: "قبل 4 ساعات" },
    { name: "آمال كباشي حددت مواعيد الامتحانات", time: "قبل 50د" },
    { name: "محمد عمر اضاف طالب جديد", time: "قبل ساعتان" },
    { name: "محمد عمر اضاف بيانات معلم", time: "قبل 15د" },
  ];
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow">
      <h2 className="mb-10 text-lg font-semibold">الانشطة الحالية</h2>
      <div className="space-y-2">
        {data.map(({ name, time }, id) => (
          <div
            className={`flex items-center gap-3 ${id !== data.length - 1 && "border-b"} border-b-slate-200 py-3`}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-400/30 text-orange-500">
              {name.charAt(0)}
            </div>
            <div>
              <h3>{name}</h3>
              <p className="text-sm text-slate-500">{time}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default RecentActivity;
