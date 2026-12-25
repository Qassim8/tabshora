import { Notice } from "@/components/ui/notice";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { StatCard } from "@/components/ui/stat-card";
import { rateText } from "@/features/attendance/lib/rate";
import { AwayChart } from "@/features/attendance/components/AwayChart";
import { usePermission } from "@/auth/usePermission";
import {
  useAbsenceFollowUp,
  useAbsences,
  useAttendanceDay,
} from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { absentOf, totalOf } from "@/shared/attendance";
import { addDays, weekdayAr } from "@/shared/dates";
import type { AttendanceDay } from "@/shared/schemas";
import { More, Nothing, Pair, TileLink } from "./parts";

const DAYS = 30;
const ABSENT_SHOWN = 5;

/** «اليوم», or the last school day's name on a Friday. */
const dayWord = (d: AttendanceDay | undefined) =>
  !d || d.date === d.today ? "اليوم" : `يوم ${weekdayAr(d.date)}`;

const waitingOf = (d: AttendanceDay) =>
  d.sections.filter((s) => !s.session).length;

/** The day's rate and its absent; both open the day. */
export function AttendanceTiles() {
  const day = useAttendanceDay(null);
  const d = day.data;
  const taken = d ? totalOf(d.counts) > 0 : false;
  return (
    <>
      <TileLink to="/attendance">
        <StatCard
          label={`نسبة الحضور ${dayWord(d)}`}
          loading={day.isPending}
          value={d ? rateText(d.rate) : "—"}
          hint={
            d &&
            (waitingOf(d) > 0
              ? `شعب لم تُسجَّل بعد: ${waitingOf(d)}`
              : "سُجّل حضور كل الشعب")
          }
        />
      </TileLink>
      <TileLink to="/attendance">
        <StatCard
          label={`الغائبون ${dayWord(d)}`}
          loading={day.isPending}
          value={d && taken ? absentOf(d.counts) : "—"}
          hint={
            d && taken
              ? `بعذر: ${d.counts.excused} · المتأخرون: ${d.counts.late}`
              : "لم يُسجَّل حضور بعد"
          }
        />
      </TileLink>
    </>
  );
}

/** The sections whose attendance is still to be recorded, one press away. */
export function WaitingSections() {
  const may = usePermission("create", "attendance");
  const day = useAttendanceDay(null, { enabled: may });
  if (!may) return null;
  return (
    <PageSection
      title={`شعب لم يُسجَّل حضورها ${dayWord(day.data)}`}
      actions={<More to="/attendance">صفحة الحضور</More>}
    >
      <QueryState query={day}>
        {(d) => {
          const waiting = d.sections.filter((s) => !s.session);
          if (d.problem) return <Nothing>{d.problem}</Nothing>;
          if (d.sections.length === 0)
            return <Nothing>لا شعب فيها طلاب مسجلون.</Nothing>;
          if (waiting.length === 0)
            return <Nothing>سُجّل حضور كل الشعب.</Nothing>;
          return (
            <ul className="grid max-h-80 divide-y overflow-y-auto">
              {waiting.map((s) => (
                <li
                  key={s.sectionId}
                  className="flex flex-wrap items-center justify-between gap-x-4 py-2.5 first:pt-0 last:pb-0"
                >
                  <More to={`/attendance?open=${s.sectionId}`}>
                    {`${s.gradeName} — ${s.sectionName}`}
                  </More>
                  <span className="text-small text-muted-foreground">
                    عدد الطلاب: {s.students}
                  </span>
                </li>
              ))}
            </ul>
          );
        }}
      </QueryState>
    </PageSection>
  );
}

/** Shown only while someone waits for a word with the guardian (DEC-052). */
export function FollowUpNotice() {
  const list = useAbsenceFollowUp();
  const waiting = list.data?.rows.filter((r) => !r.notified).length ?? 0;
  if (waiting === 0) return null;
  return (
    <Notice
      tone="warning"
      title={`طلاب تكرر غيابهم بلا عذر: ${waiting}`}
      actions={<More to="/attendance?tab=follow">متابعة الغياب</More>}
    >
      لم يُبلَّغ أولياء أمورهم بعد آخر غياب.
    </Notice>
  );
}

/** Thirty days: who was away each day, and who was away the most. */
export function AttendanceCharts() {
  const today = useToday();
  const report = useAbsences({ from: addDays(today, 1 - DAYS), to: today });
  const mayOpen = usePermission("view", "students");
  return (
    <QueryState query={report}>
      {(r) => {
        const absent = r.students
          .filter((s) => absentOf(s.counts) > 0)
          .slice(0, ABSENT_SHOWN);
        return (
          <Pair>
            <PageSection
              title="الغياب والتأخر"
              description={`آخر ${DAYS} يوماً · نسبة الحضور: ${rateText(r.rate)}`}
            >
              <AwayChart days={r.days} />
            </PageSection>
            <PageSection
              title="الأكثر غياباً"
              description={`آخر ${DAYS} يوماً`}
              actions={<More to="/attendance?tab=report">سجل الغياب</More>}
            >
              {absent.length === 0 ? (
                <Nothing>لا غياب مسجَّل في هذه الأيام.</Nothing>
              ) : (
                <ul className="grid divide-y">
                  {absent.map((s) => (
                    <li
                      key={`${s.studentId}|${s.sectionId}`}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                    >
                      <span className="grid">
                        {mayOpen ? (
                          <More to={`/students/${s.studentId}`}>
                            {s.fullName}
                          </More>
                        ) : (
                          <span className="font-medium">{s.fullName}</span>
                        )}
                        <span className="text-caption text-muted-foreground">
                          {s.gradeName} — {s.sectionName}
                        </span>
                      </span>
                      <span className="text-small">
                        أيام الغياب: {absentOf(s.counts)}
                        {s.counts.excused > 0 && (
                          <span className="text-muted-foreground">
                            {" "}
                            (بعذر: {s.counts.excused})
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </PageSection>
          </Pair>
        );
      }}
    </QueryState>
  );
}
