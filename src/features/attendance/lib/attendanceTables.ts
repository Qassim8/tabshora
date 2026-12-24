/** «سجل الغياب» as plain tables: the same on screen, on paper and in Excel. */
import type { ReportTable } from "@/features/reports/lib/reportTables";
import { formatDateAr } from "@/shared/dates";
import type { AbsenceReport } from "@/shared/schemas";
import { rateText } from "./rate";

export function absenceTables(
  r: AbsenceReport,
  options: {
    /** Names the branch when several are shown. */
    branch: boolean;
    /** Links to the student's file, for whoever may open it. */
    links: boolean;
  },
): { students: ReportTable; days: ReportTable } {
  return {
    students: {
      id: "absent-students",
      title: "الطلاب الأكثر غياباً",
      currency: null,
      headers: [
        "الطالب",
        "الصف والشعبة",
        ...(options.branch ? ["الفرع"] : []),
        "غائب",
        "غائب بعذر",
        "متأخر",
        "آخر غياب",
      ],
      numeric: [
        false,
        false,
        ...(options.branch ? [false] : []),
        true,
        true,
        true,
        false,
      ],
      rows: r.students.map((s) => ({
        cells: [
          options.links
            ? { text: s.fullName, to: `/students/${s.studentId}` }
            : s.fullName,
          `${s.gradeName} — ${s.sectionName}`,
          ...(options.branch ? [s.branchName] : []),
          s.counts.absent,
          s.counts.excused,
          s.counts.late,
          s.lastAbsence ? formatDateAr(s.lastAbsence) : "",
        ],
      })),
    },
    days: {
      id: "attendance-days",
      title: "يوماً بيوم",
      currency: null,
      headers: ["اليوم", "حاضر", "متأخر", "غائب", "غائب بعذر", "نسبة الحضور"],
      numeric: [false, true, true, true, true, true],
      rows: r.days.length === 0
        ? []
        : [
            ...r.days.map((d) => ({
              cells: [
                {
                  text: formatDateAr(d.date),
                  to: `/attendance?date=${d.date}`,
                },
                d.counts.present,
                d.counts.late,
                d.counts.absent,
                d.counts.excused,
                rateText(d.rate),
              ],
            })),
            {
              cells: [
                "المجموع",
                r.counts.present,
                r.counts.late,
                r.counts.absent,
                r.counts.excused,
                rateText(r.rate),
              ],
              strong: true,
            },
          ],
    },
  };
}
