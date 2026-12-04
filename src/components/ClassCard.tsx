import { LuEllipsis, LuMapPin, LuSchool, LuUsers } from "react-icons/lu";

type ClassCardProps = {
  name: string;
  /** null = no capacity set. */
  capacity: number | null;
  count: number;
  mentor: string | null;
  room: string | null;
  branchName: string;
  /** Stage order (1 = first stage); picks the accent line. */
  stageOrder: number;
};

const accentByStage: Record<number, string> = {
  1: "from-blue-500 to-blue-300",
  2: "from-red-500 to-red-300",
  3: "from-green-500 to-green-300",
};

const ClassCard = ({
  name,
  capacity,
  count,
  mentor,
  room,
  branchName,
  stageOrder,
}: ClassCardProps) => {
  const accent = accentByStage[stageOrder] ?? "from-slate-500 to-slate-300";
  return (
    <div className="card-container overflow-hidden rounded-3xl p-0!">
      {/* Gradient line */}
      <div className={`h-1.5 w-full bg-linear-to-l ${accent}`}></div>

      <div className="flex flex-col gap-3 p-5">
        <div className="flex justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-semibold">{name}</h2>
          </div>

          <div className="cursor-pointer text-slate-500 transition-colors duration-200 hover:text-slate-600">
            <LuEllipsis className="text-2xl" />
          </div>
        </div>

        <div className="flex items-center gap-5 py-3">
          <div className="flex-1 space-y-1 rounded-2xl bg-slate-100 p-2">
            <p className="text-sm text-slate-500">السعة</p>
            <p className="font-medium">{capacity ?? "—"}</p>
          </div>

          <div className="flex-1 space-y-1 rounded-2xl bg-slate-100 p-2">
            <p className="text-sm text-slate-500">الطلاب</p>
            <p className="font-medium">{count}</p>
          </div>
        </div>

        <div className="space-y-1 text-sm text-slate-500">
          <div className="flex items-center gap-2">
            <LuUsers />
            <p>{mentor ?? "بلا رائد فصل"}</p>
          </div>

          <div className="flex items-center gap-2">
            <LuMapPin />
            <p>{room ?? "—"}</p>
          </div>

          <div className="flex items-center gap-2">
            <LuSchool />
            <p>{branchName}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ClassCard;
