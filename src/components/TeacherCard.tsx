import { GoDotFill } from "react-icons/go";
import {
  LuCalendar,
  LuEllipsisVertical,
  LuMail,
  LuPhone,
} from "react-icons/lu";
import type { Teacher } from "../pages/Teachers";

const TeacherCard = ({
  name,
  specialist,
  email,
  experience,
  phone,
  joined,
  classes,
}: Teacher) => {
  return (
    <div className="card-container p-5! flex flex-col gap-3">
      <div className="flex justify-between">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 text-orange-500 bg-orange-200/50 rounded-full flex justify-center items-center">
            {name?.charAt(0)}
          </div>
          <div className="">
            <h2 className="font-semibold">{name}</h2>
            <p className="text-slate-500 text-sm">{specialist}</p>
          </div>
        </div>
        <div className="text-slate-500 text-xl cursor-pointer ">
          <LuEllipsisVertical />
        </div>
      </div>
      <div className="flex items-center gap-2 py-5 mb-2 border-b border-b-slate-200">
        {classes?.map((name) => (
          <div className="text-xs py-1.5 px-3 text-emerald-600 bg-emerald-100 rounded-full">
            {name}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 text-slate-500">
        <LuMail />
        <p className="text-sm">{email}</p>
      </div>
      <div className="flex items-center gap-2 text-slate-500">
        <LuPhone />
        <p className="text-sm">{phone}</p>
      </div>
      <div className="flex justify-between items-center text-slate-500">
        <div className="flex items-center gap-2">
          <LuCalendar />
          <p className="text-sm">{joined?.split("-")[0]}</p>
        </div>
        <div className="flex items-center gap-1 text-xs py-1.5 px-3 text-emerald-600 bg-emerald-100 rounded-full">
          <GoDotFill />
          <p>{experience} سنوات خبرة</p>
        </div>
      </div>
    </div>
  );
};

export default TeacherCard;
