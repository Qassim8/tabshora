import { RechartsDevtools } from "@recharts/devtools";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const StudentStats = () => {
  const data = [
    { month: "ينا", students: 320 },
    { month: "فبر", students: 345 },
    { month: "مار", students: 380 },
    { month: "أبر", students: 420 },
    { month: "ماي", students: 460 },
    { month: "يون", students: 490 },
    { month: "يول", students: 540 },
    { month: "أغس", students: 610 },
  ];

  return (
    <div className="h-112.5 rounded-3xl border border-slate-200 bg-white p-5 shadow">
      <div className="mb-5 space-y-1">
        <h2 className="text-lg">نمو الطلاب</h2>
        <p className="text-slate-500">تتبع عدد الطلاب اخر 8 اشهر</p>
      </div>
      <div className="h-80">
        <AreaChart
          style={{
            width: "100%",
            height: "100%",
            aspectRatio: 1.618,
          }}
          responsive
          data={data}
        >
          <defs>
            <linearGradient id="studentsGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />

              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
            </linearGradient>
          </defs>

          {/* خطوط أفقية فقط */}

          <CartesianGrid vertical={false} stroke="#e2e8f0" />

          <XAxis
            dataKey="month"
            axisLine={false}
            tickLine={false}
            interval={0}
          />

          <YAxis width={45} tickMargin={15} axisLine={false} tickLine={false} />

          <Tooltip />

          <Area
            type="monotone"
            dataKey="students"
            stroke="#3b82f6"
            strokeWidth={3}
            fill="url(#studentsGradient)"
            name="الطلاب"
            animationBegin={200}
            animationDuration={1500}
            activeDot={{
              r: 6,
            }}
          />

          <RechartsDevtools />
        </AreaChart>
      </div>
    </div>
  );
};

export default StudentStats;
