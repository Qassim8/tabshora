import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  PencilIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DayOffNotice } from "@/components/ui/day-off-notice";
import { IconButton } from "@/components/ui/icon-button";
import { Notice } from "@/components/ui/notice";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { useAttendanceDay } from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import {
  attendanceRate,
  besideAttendanceDay,
  isAttendanceDay,
} from "@/shared/attendance";
import { formatDateAr, relativeTimeAr } from "@/shared/dates";
import { attendanceStatusLabels } from "@/shared/labels";
import {
  IsoDate,
  type AttendanceDay,
  type AttendanceDaySection,
  type Id,
} from "@/shared/schemas";
import { rateText } from "../lib/rate";
import { AttendanceFigures } from "./AttendanceFigures";
import { AttendanceSheetPanel } from "./AttendanceSheetPanel";
import { AttendanceTabs } from "./AttendanceTabs";

const sectionTitle = (s: { gradeName: string; sectionName: string }) =>
  `${s.gradeName} — ${s.sectionName}`;

/**
 * One school day: its sections, which are recorded and which wait. `?date=`
 * holds the day; none = today, or the last school day before a Friday.
 */
export function DayView() {
  const [params, setParams] = useSearchParams();
  const asked = IsoDate.safeParse(params.get("date"));
  const day = useAttendanceDay(asked.success ? asked.data : null);
  const [open, setOpen] = useState<{ sectionId: Id; date: IsoDate } | null>(
    null,
  );
  const next = day.data?.sections.find((s) => !s.session && s.canSave);
  // `?open=` (the home page's list) opens a section of the day shown.
  const linked = day.data?.sections.find(
    (s) => s.sectionId === params.get("open") && (s.canSave || s.session),
  );
  const shown =
    open ??
    (day.data && linked
      ? { sectionId: linked.sectionId, date: day.data.date }
      : null);
  const show = (date: IsoDate | null) =>
    setParams(date ? { date } : {}, { replace: true });
  const close = () => {
    setOpen(null);
    if (params.has("open")) show(asked.success ? asked.data : null);
  };

  return (
    <PageContainer>
      <PageHeader
        title="الحضور"
        description="كل شعبة مرة في اليوم: الجميع حاضر، ثم غيّر حالة من غاب أو تأخر."
        actions={
          next &&
          day.data && (
            <Button
              onClick={() =>
                setOpen({ sectionId: next.sectionId, date: day.data.date })
              }
            >
              <CheckIcon aria-hidden />
              تسجيل {sectionTitle(next)}
            </Button>
          )
        }
      />
      <AttendanceTabs current="day" />
      <QueryState query={day}>
        {(d) => (
          <Day
            day={d}
            onShow={show}
            onOpen={(sectionId) => setOpen({ sectionId, date: d.date })}
          />
        )}
      </QueryState>
      {shown && (
        <AttendanceSheetPanel
          key={`${shown.sectionId}|${shown.date}`}
          sectionId={shown.sectionId}
          date={shown.date}
          onClose={close}
        />
      )}
    </PageContainer>
  );
}

function Day({
  day: d,
  onShow,
  onOpen,
}: {
  day: AttendanceDay;
  onShow: (date: IsoDate | null) => void;
  onOpen: (sectionId: Id) => void;
}) {
  const { single } = useBranchMode();
  const after = besideAttendanceDay(d.date, 1);
  const waiting = d.sections.filter((s) => !s.session).length;
  const several = new Set(d.sections.map((s) => s.branchId)).size > 1;
  return (
    <>
      {/* A day that takes no entry says why itself, below. */}
      {!isAttendanceDay(d.today) && !d.problem && (
        <DayOffNotice mayFill={d.sections.some((s) => s.canSave)} />
      )}
      <nav aria-label="اختيار اليوم" className="grid justify-items-start gap-1">
        <div className="flex items-center gap-3 max-sm:w-full">
          <IconButton
            variant="outline"
            label="اليوم السابق"
            icon={<ChevronRightIcon />}
            onClick={() => onShow(besideAttendanceDay(d.date, -1))}
          />
          <span
            aria-live="polite"
            className="min-w-0 font-semibold max-sm:flex-1 max-sm:text-center"
          >
            {d.date === d.today ? "اليوم: " : ""}
            {formatDateAr(d.date)}
          </span>
          <IconButton
            variant="outline"
            label="اليوم التالي"
            icon={<ChevronLeftIcon />}
            disabled={after > d.today}
            onClick={() => onShow(after)}
          />
        </div>
        {after <= d.today && (
          <Button variant="link" className="px-0" onClick={() => onShow(null)}>
            العودة إلى آخر يوم دراسي
          </Button>
        )}
      </nav>
      {d.problem && <Notice tone="info">{d.problem}</Notice>}
      {d.sections.length === 0 ? (
        <PageSection>
          <p className="text-muted-foreground">
            لا طلاب مسجلين في الشعب في هذا اليوم. سجّل الطلاب أولاً من{" "}
            <Link to="/students" className="font-medium text-primary underline">
              صفحة الطلاب
            </Link>
            .
          </p>
        </PageSection>
      ) : (
        <>
          <AttendanceFigures
            label="أرقام اليوم"
            counts={d.counts}
            unit="الطلاب المسجَّل حضورهم"
          />
          <PageSection
            title="الشعب"
            description={
              waiting === 0
                ? "سُجّل حضور كل الشعب."
                : `شعب لم تُسجَّل بعد: ${waiting}`
            }
          >
            <ul className="grid min-w-0 divide-y">
              {d.sections.map((s) => (
                <SectionRow
                  key={s.sectionId}
                  section={s}
                  branch={!single && several}
                  onOpen={() => onOpen(s.sectionId)}
                />
              ))}
            </ul>
          </PageSection>
        </>
      )}
    </>
  );
}

function SectionRow({
  section: s,
  branch,
  onOpen,
}: {
  section: AttendanceDaySection;
  branch: boolean;
  onOpen: () => void;
}) {
  const away = s.counts
    ? (["absent", "excused", "late"] as const).filter(
        (k) => (s.counts?.[k] ?? 0) > 0,
      )
    : [];
  const [verb, Icon] = !s.canSave
    ? (["عرض", EyeIcon] as const)
    : s.session
      ? (["تعديل", PencilIcon] as const)
      : (["تسجيل", CheckIcon] as const);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="grid min-w-0 flex-1 basis-56 gap-1">
        <p className="font-medium">
          {sectionTitle(s)}
          {branch && (
            <span className="font-normal text-muted-foreground">
              {" "}
              ({s.branchName})
            </span>
          )}
        </p>
        <p className="text-small text-muted-foreground">
          عدد الطلاب: {s.students}
          {s.session &&
            ` · سجّله ${s.session.takenByName} ${relativeTimeAr(s.session.takenAt)}`}
          {s.session?.updatedByName && ` · عدّله ${s.session.updatedByName}`}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-small">
        {s.counts ? (
          <>
            {away.length === 0 ? (
              <span>الجميع حاضر</span>
            ) : (
              away.map((k) => (
                <span key={k}>
                  {attendanceStatusLabels[k]}: {s.counts?.[k]}
                </span>
              ))
            )}
            <span className="tabular font-semibold">
              {rateText(attendanceRate(s.counts))}
            </span>
          </>
        ) : (
          <Badge variant="neutral">لم يُسجَّل</Badge>
        )}
      </div>
      {(s.session || s.canSave) && (
        <Button
          size="md"
          variant="outline"
          aria-label={`${verb} حضور ${sectionTitle(s)}`}
          onClick={onOpen}
        >
          <Icon aria-hidden />
          {verb}
        </Button>
      )}
    </li>
  );
}
