import { useState } from "react";
import {
  MonthCalendar,
  type CalendarDay,
} from "@/components/ui/month-calendar";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { AttendanceFigures } from "@/features/attendance/components/AttendanceFigures";
import { useStudentAttendance } from "@/hooks/queries";
import { attendanceMonthOf, isAttendanceDay } from "@/shared/attendance";
import { formatDateAr } from "@/shared/dates";
import { attendanceStatusLabels } from "@/shared/labels";
import type {
  AttendanceStatus,
  Id,
  IsoDate,
  IsoMonth,
  StudentAttendance,
} from "@/shared/schemas";

const tones: Record<AttendanceStatus, string> = {
  present: "bg-success-subtle",
  late: "bg-warning-subtle border-chart-4",
  absent: "bg-destructive-subtle border-chart-2",
  excused: "bg-info-subtle border-chart-3",
};
/** Short enough for a day's box on a phone. */
const short: Record<AttendanceStatus, string> = {
  ...attendanceStatusLabels,
  excused: "بعذر",
};

/** One student's year (DEC-052): the figures, a calendar, and the days away. */
export function AttendanceTab({ studentId }: { studentId: Id }) {
  const attendance = useStudentAttendance(studentId);
  return (
    <QueryState
      query={attendance}
      notFound={{ title: "لا حضور لهذا الطالب في هذا العام" }}
    >
      {(a) => <Year attendance={a} />}
    </QueryState>
  );
}

function Year({ attendance: a }: { attendance: StudentAttendance }) {
  const [month, setMonth] = useState<IsoMonth>(() =>
    attendanceMonthOf(a.today, { startDate: a.from, endDate: a.to }),
  );
  const byDate = new Map(a.days.map((d) => [d.date, d]));
  const day = (date: IsoDate): CalendarDay | null => {
    const d = byDate.get(date);
    if (d)
      return {
        label: [attendanceStatusLabels[d.status], d.note]
          .filter(Boolean)
          .join("، "),
        className: tones[d.status],
        content: (
          <span className="text-[11px] font-medium sm:text-small">
            {short[d.status]}
          </span>
        ),
      };
    if (!isAttendanceDay(date)) return { label: "إجازة", disabled: true };
    return date > a.today
      ? { label: "لم يأتِ بعد", disabled: true }
      : { label: "لم يُسجَّل" };
  };
  const away = a.days.filter((d) => d.status !== "present").reverse();

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <AttendanceFigures
        label="أرقام حضور الطالب"
        counts={a.counts}
        unit="أيام مسجَّلة هذا العام"
      />
      <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <PageSection title="التقويم">
          <MonthCalendar
            label="تقويم حضور الطالب"
            month={month}
            onMonth={setMonth}
            from={a.from}
            to={a.to}
            today={a.today}
            day={day}
          />
        </PageSection>
        <PageSection title="أيام الغياب والتأخر" description="الأحدث أولاً">
          {away.length === 0 ? (
            <p className="text-muted-foreground">
              لا غياب ولا تأخر مسجَّل هذا العام.
            </p>
          ) : (
            <ul className="grid max-h-[28rem] divide-y overflow-y-auto">
              {away.map((d) => (
                <li
                  key={d.date}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                >
                  <span className="grid gap-0.5">
                    <span>{formatDateAr(d.date)}</span>
                    {d.note && (
                      <span className="text-small text-muted-foreground">
                        {d.note}
                      </span>
                    )}
                  </span>
                  <StatusBadge kind="attendance" status={d.status} />
                </li>
              ))}
            </ul>
          )}
        </PageSection>
      </div>
    </div>
  );
}
