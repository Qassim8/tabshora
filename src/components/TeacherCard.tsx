import { GoDotFill } from "react-icons/go";
import {
  LuCalendar,
  LuEllipsisVertical,
  LuMail,
  LuPhone,
} from "react-icons/lu";

type TeacherCardProps = {
  name: string;
  specialty: string | null;
  email: string | null;
  phone: string | null;
  /** YYYY-MM-DD */
  hireDate: string;
  experienceYears: number;
  classes: { id: string; name: string }[];
};

const TeacherCard = ({
  name,
  specialty,
  email,
  experienceYears,
  phone,
  hireDate,
  classes,
}: TeacherCardProps) => {
  return (
    <div className="card-container flex flex-col gap-3 p-5!">
      <div className="flex justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-orange-200/50 text-orange-500">
            {name.charAt(0)}
          </div>
          <div className="">
            <h2 className="font-semibold">{name}</h2>
            <p className="text-sm text-slate-500">{specialty ?? "—"}</p>
          </div>
        </div>
        <div className="cursor-pointer text-xl text-slate-500">
          <LuEllipsisVertical />
        </div>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2 border-b border-b-slate-200 py-5">
        {classes.length === 0 ? (
          <span className="text-xs text-slate-400">لا توجد فصول مسندة</span>
        ) : (
          classes.map((c) => (
            <div
              key={c.id}
              className="rounded-full bg-emerald-100 px-3 py-1.5 text-xs text-emerald-600"
            >
              {c.name}
            </div>
          ))
        )}
      </div>
      <div className="flex items-center gap-2 text-slate-500">
        <LuMail />
        <p className="text-sm">{email ?? "—"}</p>
      </div>
      <div className="flex items-center gap-2 text-slate-500">
        <LuPhone />
        <p className="text-sm" dir="ltr">
          {phone ?? "—"}
        </p>
      </div>
      <div className="flex items-center justify-between text-slate-500">
        <div className="flex items-center gap-2">
          <LuCalendar />
          <p className="text-sm">{hireDate.slice(0, 4)}</p>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1.5 text-xs text-emerald-600">
          <GoDotFill />
          <p>{experienceYears} سنوات خبرة</p>
        </div>
      </div>
    </div>
  );
};

export default TeacherCard;
