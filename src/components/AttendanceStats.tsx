import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RechartsDevtools } from "@recharts/devtools";

const AttendestStats = () => {
  const data = [
    {
      day: "الأحد",
      attendance: 420,
      absent: 35,
    },
    {
      day: "الإثنين",
      attendance: 450,
      absent: 20,
    },
    {
      day: "الثلاثاء",
      attendance: 430,
      absent: 30,
    },
    {
      day: "الأربعاء",
      attendance: 470,
      absent: 15,
    },
    {
      day: "الخميس",
      attendance: 410,
      absent: 45,
    },
    {
      day: "الجمعة",
      attendance: 390,
      absent: 60,
    },
  ];

  return (
    <div className="h-112.5 rounded-3xl border border-slate-200 bg-white p-5 shadow">
      <div className="mb-5 space-y-1">
        <h2 className="text-lg">نظرة على الحضور</h2>
        <p className="text-slate-500">
          تتبع عدد الطلاب الحضور والغياب بصورة عامة اخر اسبوع
        </p>
      </div>
      <div className="h-80 w-full">
        <BarChart
          style={{
            width: "100%",
            height: "100%",

            aspectRatio: 1.618,
          }}
          responsive
          data={data}
          margin={{
            top: 5,
            right: 0,
            left: 0,
            bottom: 5,
          }}
        >
          <CartesianGrid vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="day" />
          <YAxis width={45} tickMargin={25} axisLine={false} tickLine={false} />
          <Tooltip />
          <Legend />

          <Bar
            dataKey="attendance"
            fill="#22c55e"
            name="الحضور"
            radius={[10, 10, 0, 0]}
          />

          <Bar
            dataKey="absent"
            fill="#ef4444"
            name="الغياب"
            radius={[10, 10, 0, 0]}
          />
          <RechartsDevtools />
        </BarChart>
      </div>
    </div>
  );
};

export default AttendestStats;
