export type ActivityItem = { id: string; name: string; time: string };

const RecentActivity = ({ items }: { items: ActivityItem[] }) => {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow">
      <h2 className="mb-10 text-lg font-semibold">الانشطة الحالية</h2>
      {items.length === 0 ? (
        <p className="py-3 text-sm text-slate-500">لا توجد أنشطة حديثة</p>
      ) : (
        <div className="space-y-2">
          {items.map(({ id, name, time }, i) => (
            <div
              key={id}
              className={`flex items-center gap-3 ${i !== items.length - 1 ? "border-b" : ""} border-b-slate-200 py-3`}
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
      )}
    </div>
  );
};

export default RecentActivity;
