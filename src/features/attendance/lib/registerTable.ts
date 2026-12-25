/** «كشف الشعبة» as a plain table: the same on paper and in Excel (DEC-052). */
import type { ReportTable } from "@/features/reports/lib/reportTables";
import { monthNameAr } from "@/shared/dates";
import { attendanceStatusLabels } from "@/shared/labels";
import type { AttendanceStatus, SectionRegister } from "@/shared/schemas";
import { rateText } from "./rate";

/** One letter a day: a month has to fit the page. */
export const MARKS: Record<AttendanceStatus, string> = {
  present: "ح",
  late: "ت",
  absent: "غ",
  excused: "ع",
};

export const MARKS_NOTE = `${(Object.keys(MARKS) as AttendanceStatus[])
  .map((s) => `${MARKS[s]} = ${attendanceStatusLabels[s]}`)
  .join("، ")}. اليوم الفارغ لم يُسجَّل حضوره.`;

export const dayOfMonth = (date: string): string => String(Number(date.slice(8)));

export function registerTable(r: SectionRegister): ReportTable {
  const totals = [
    attendanceStatusLabels.absent,
    attendanceStatusLabels.excused,
    attendanceStatusLabels.late,
    "النسبة",
  ];
  return {
    id: "section-register",
    title: monthNameAr(r.month, true),
    currency: null,
    headers: ["الطالب", ...r.days.map((d) => dayOfMonth(d.date)), ...totals],
    numeric: [false, ...r.days.map(() => false), ...totals.map(() => true)],
    narrow: [false, ...r.days.map(() => true), ...totals.map(() => false)],
    rows: r.students.map((s) => ({
      cells: [
        s.fullName,
        ...s.statuses.map((x) => (x ? MARKS[x] : "")),
        s.counts.absent,
        s.counts.excused,
        s.counts.late,
        rateText(s.rate),
      ],
    })),
    note: MARKS_NOTE,
  };
}
