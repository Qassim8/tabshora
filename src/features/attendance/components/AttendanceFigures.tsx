import { StatCard } from "@/components/ui/stat-card";
import { attendanceRate, totalOf } from "@/shared/attendance";
import type { AttendanceCounts } from "@/shared/schemas";
import { rateText } from "../lib/rate";

/** The rate, then how many of each status. */
export function AttendanceFigures({
  label,
  counts,
  unit,
}: {
  label: string;
  counts: AttendanceCounts;
  /** What is counted: a student once on a day, once a day in a period. */
  unit: string;
}) {
  return (
    <section
      aria-label={label}
      className="grid grid-cols-2 gap-3 lg:grid-cols-5"
    >
      <StatCard
        className="max-lg:col-span-2"
        label="نسبة الحضور"
        value={rateText(attendanceRate(counts))}
        hint={`${unit}: ${totalOf(counts)}`}
      />
      <StatCard label="حاضر" value={counts.present} />
      <StatCard label="متأخر" value={counts.late} hint="يُحسب حاضراً" />
      <StatCard label="غائب" value={counts.absent} hint="بلا عذر" />
      <StatCard label="غائب بعذر" value={counts.excused} />
    </section>
  );
}
