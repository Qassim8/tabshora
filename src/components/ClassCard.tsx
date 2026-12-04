import { LuClock, LuEllipsis, LuMapPin, LuUsers } from "react-icons/lu";
import type { Class } from "../pages/Classes";

const ClassCard = ({
  name,
  capacity,
  count,
  mentor,
  room,
  time,
  grade,
}: Class) => {
  return (
    <div className="card-container p-0! overflow-hidden rounded-3xl">
      {/* Gradient line */}
      {grade === "ابتدائي" && (
        <div className="h-1.5 w-full bg-linear-to-l from-blue-500 to-blue-300"></div>
      )}
      {grade === "متوسط" && (
        <div className="h-1.5 w-full bg-linear-to-l from-red-500 to-red-300"></div>
      )}
      {grade === "ثانوي" && (
        <div className="h-1.5 w-full bg-linear-to-l from-green-500 to-green-300"></div>
      )}

      <div className="p-5 flex flex-col gap-3">
        <div className="flex justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-semibold">{name}</h2>
          </div>

          <div className="text-slate-500 cursor-pointer transition-colors duration-200 hover:text-slate-600">
            <LuEllipsis className="text-2xl" />
          </div>
        </div>

        <div className="flex items-center gap-5 py-3">
          <div className="flex-1 p-2 rounded-2xl bg-slate-100 space-y-1">
            <p className="text-slate-500 text-sm">السعة</p>
            <p className="font-medium">{capacity}</p>
          </div>

          <div className="flex-1 p-2 rounded-2xl bg-slate-100 space-y-1">
            <p className="text-slate-500 text-sm">الطلاب</p>
            <p className="font-medium">{count}</p>
          </div>
        </div>

        <div className="space-y-1 text-sm text-slate-500">
          <div className="flex items-center gap-2">
            <LuUsers />
            <p>{mentor}</p>
          </div>

          <div className="flex items-center gap-2">
            <LuMapPin />
            <p>{room}</p>
          </div>

          <div className="flex items-center gap-2">
            <LuClock />
            <p>{time}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ClassCard;
