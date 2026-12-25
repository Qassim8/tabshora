import { Link } from "react-router";
import { usePermission } from "@/auth/usePermission";
import { cn } from "@/lib/utils";
import { formatDateAr, weekdayAr } from "@/shared/dates";
import { attendanceStatusLabels } from "@/shared/labels";
import type { AttendanceStatus, SectionRegister } from "@/shared/schemas";
import { MARKS, dayOfMonth } from "../lib/registerTable";
import { rateText } from "../lib/rate";

const tones: Record<AttendanceStatus, string> = {
  present: "text-muted-foreground",
  late: "bg-warning-subtle font-semibold",
  absent: "bg-destructive-subtle font-semibold text-destructive",
  excused: "bg-info-subtle font-semibold",
};

/** The month on screen: the names stay in place while the days scroll. */
export function RegisterTable({ register: r }: { register: SectionRegister }) {
  const mayOpen = usePermission("view", "students");
  return (
    <div className="relative max-w-full overflow-x-auto rounded-lg border" tabIndex={0} role="region" aria-label="جدول حضور الشهر">
      <table className="w-full border-separate border-spacing-0 text-small">
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky start-0 z-10 min-w-36 border-b bg-card p-2 text-start"
            >
              الطالب
            </th>
            {r.days.map((d) => (
              <th
                key={d.date}
                scope="col"
                aria-label={formatDateAr(d.date)}
                className="border-s border-b p-1 text-center font-medium"
              >
                <span className="tabular block">{dayOfMonth(d.date)}</span>
                <span className="block text-[10px] font-normal text-muted-foreground">
                  {weekdayAr(d.date).replace("ال", "").slice(0, 3)}
                </span>
              </th>
            ))}
            <th scope="col" className="border-s border-b p-2">
              الغياب
            </th>
            <th scope="col" className="border-s border-b p-2 whitespace-nowrap">
              النسبة
            </th>
          </tr>
        </thead>
        <tbody>
          {r.students.map((s) => (
            <tr key={s.studentId}>
              <th
                scope="row"
                className="sticky start-0 z-10 border-b bg-card p-2 text-start font-medium"
              >
                {mayOpen ? (
                  <Link
                    to={`/students/${s.studentId}?tab=attendance`}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {s.fullName}
                  </Link>
                ) : (
                  s.fullName
                )}
              </th>
              {s.statuses.map((status, i) => (
                <td
                  key={r.days[i]?.date ?? i}
                  className={cn(
                    "min-w-8 border-s border-b p-1 text-center",
                    status && tones[status],
                  )}
                >
                  {status && (
                    <>
                      <span aria-hidden>{MARKS[status]}</span>
                      <span className="sr-only">
                        {attendanceStatusLabels[status]}
                      </span>
                    </>
                  )}
                </td>
              ))}
              <td className="tabular border-s border-b p-2 text-center">
                {s.counts.absent + s.counts.excused}
              </td>
              <td className="tabular border-s border-b p-2 text-center">
                {rateText(s.rate)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
