import { useNavigate } from "react-router";
import {
  MonthCalendar,
  type CalendarDay,
} from "@/components/ui/month-calendar";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { useAbsences } from "@/hooks/queries";
import { absentOf, isAttendanceDay, totalOf } from "@/shared/attendance";
import { monthRange } from "@/shared/dates";
import type { AbsenceReport, IsoDate } from "@/shared/schemas";
import { rateText } from "../lib/rate";
import { useMonth } from "../lib/useMonth";
import { AttendanceFigures } from "./AttendanceFigures";
import { AttendanceTabs } from "./AttendanceTabs";

/** A fifth of the students away is already the darkest. */
const DARKEST = 0.2;

/** One hue, darker with the share away; never so dark that the text is lost. */
const shade = (share: number) =>
  `color-mix(in oklab, var(--chart-2) ${Math.round(Math.min(share / DARKEST, 1) * 35)}%, transparent)`;

/**
 * «التقويم» (DEC-052): the month at a glance. Each day has its rate and how
 * many were away, and opens the day itself.
 */
export function CalendarView() {
  const { month, setMonth, year, today } = useMonth();
  const range = monthRange(month);
  const report = useAbsences(range, { enabled: year !== null });
  const navigate = useNavigate();

  return (
    <PageContainer>
      <PageHeader
        title="تقويم الحضور"
        description="نسبة الحضور وعدد الغائبين في كل يوم. اضغط يوماً لفتحه."
      />
      <AttendanceTabs current="calendar" />
      <QueryState query={report}>
        {(r) => (
          <>
            <AttendanceFigures
              label="أرقام الشهر"
              counts={r.counts}
              unit={`أيام مسجَّلة: ${r.days.length}، والسجلات`}
            />
            <PageSection>
              {year && (
                <MonthCalendar
                  label="تقويم الحضور"
                  month={month}
                  onMonth={setMonth}
                  from={year.startDate}
                  to={year.endDate}
                  today={today}
                  day={dayOf(r, today, r.from === range.from)}
                  onPick={(date) => void navigate(`/attendance?date=${date}`)}
                />
              )}
              <p className="text-small text-muted-foreground">
                كلما كان لون اليوم أغمق زادت نسبة الغائبين فيه. الجمعة إجازة.
              </p>
            </PageSection>
          </>
        )}
      </QueryState>
    </PageContainer>
  );
}

/** `loaded`: false while the figures are still those of the month before. */
function dayOf(r: AbsenceReport, today: IsoDate, loaded: boolean) {
  const days = new Map(r.days.map((d) => [d.date, d]));
  return (date: IsoDate): CalendarDay | null => {
    if (!isAttendanceDay(date)) return { label: "إجازة", disabled: true };
    if (date > today) return { label: "لم يأتِ بعد", disabled: true };
    if (!loaded) return { label: "جارٍ التحميل" };
    const d = days.get(date);
    if (!d)
      return {
        label: "لم يُسجَّل",
        content: (
          <span className="text-[11px] text-muted-foreground sm:text-caption">
            <span aria-hidden className="sm:hidden">
              —
            </span>
            <span className="max-sm:sr-only">لم يُسجَّل</span>
          </span>
        ),
      };
    const away = absentOf(d.counts);
    return {
      label: `نسبة الحضور ${rateText(d.rate)}، الغائبون: ${away}`,
      className: "text-foreground",
      content: (
        <>
          <span
            aria-hidden
            className="absolute inset-0 -z-10 rounded-[inherit]"
            style={{ background: shade(away / Math.max(1, totalOf(d.counts))) }}
          />
          <span className="tabular text-[11px] sm:text-body sm:font-semibold">
            {rateText(d.rate)}
          </span>
          <span className="text-caption max-sm:sr-only">
            الغائبون: {away}
          </span>
        </>
      ),
    };
  };
}
