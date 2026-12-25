/**
 * The attendance rules (DEC-051), pure and shared by the mock and the server:
 * which day may be recorded, when a correction needs a reason, the rate, and
 * how the counts are added up.
 */
import { addDays, formatDateAr, monthRange } from "./dates";
import type {
  AttendanceCounts,
  AttendanceStatus,
  FollowUpRow,
  Id,
  IsoDate,
  IsoDateTime,
} from "./schemas";

type YearDates = { startDate: IsoDate; endDate: IsoDate };

/** Friday is the week's day off (the canteen's week has the same one). */
export const isAttendanceDay = (date: IsoDate): boolean =>
  new Date(`${date}T00:00:00Z`).getUTCDay() !== 5;

/** The day the screen opens on: today, or the last school day of the year before it. */
export function attendanceDayOf(today: IsoDate, year: YearDates): IsoDate {
  const inYear =
    today > year.endDate
      ? year.endDate
      : today < year.startDate
        ? year.startDate
        : today;
  if (isAttendanceDay(inYear)) return inYear;
  const before = addDays(inYear, -1);
  return before < year.startDate ? addDays(inYear, 1) : before;
}

/** The recordable day before (`-1`) or after (`1`) this one. */
export function besideAttendanceDay(date: IsoDate, step: -1 | 1): IsoDate {
  const next = addDays(date, step);
  return isAttendanceDay(next) ? next : addDays(next, step);
}

/** Why nothing is recorded on this date, or null. */
export function attendanceDateProblem(
  date: IsoDate,
  today: IsoDate,
  year: YearDates,
): string | null {
  if (date > today) return "لا يُسجَّل الحضور لتاريخ بعد اليوم";
  if (!isAttendanceDay(date)) return "الجمعة إجازة؛ اختر يوماً آخر";
  if (date < year.startDate || date > year.endDate)
    return `التاريخ خارج العام الدراسي؛ اختر يوماً بين ${formatDateAr(year.startDate)} و${formatDateAr(year.endDate)}`;
  return null;
}

/** A correction on the day itself is part of the work; a later one says why. */
export const editNeedsReason = (date: IsoDate, today: IsoDate): boolean =>
  date < today;

export const ATTENDANCE_CHANGED =
  "سُجّل حضور هذه الشعبة أو عُدِّل بعد أن فتحت الكشف؛ أغلقه وافتحه من جديد";
export const ATTENDANCE_REASON =
  "اكتب سبب التعديل: هذا الحضور مسجَّل من يوم سابق";
export const ATTENDANCE_NOT_ENROLLED =
  "في الكشف طالب غير مسجل في هذه الشعبة بهذا التاريخ؛ أغلقه وافتحه من جديد";
export const ATTENDANCE_INCOMPLETE =
  "تغيّرت قائمة الشعبة بعد أن فتحت الكشف؛ أغلقه وافتحه من جديد لتسجيل الجميع";
export const ATTENDANCE_YEAR_ARCHIVED =
  "العام الدراسي مؤرشف: لا يُسجَّل فيه حضور";

/** What tells one saved state of a sheet from the next (null: not recorded yet). */
export const sheetVersion = (
  session: { takenAt: IsoDateTime; updatedAt: IsoDateTime | null } | null,
): IsoDateTime | null => session && (session.updatedAt ?? session.takenAt);

/** Why these records are not the section's list of that day, or null. */
export function sheetProblem(
  enrolled: ReadonlySet<Id>,
  records: readonly { enrollmentId: Id }[],
): string | null {
  const given = new Set(records.map((r) => r.enrollmentId));
  if (given.size !== records.length)
    return "لا يُسجّل الطالب مرتين في الكشف نفسه";
  for (const id of given) if (!enrolled.has(id)) return ATTENDANCE_NOT_ENROLLED;
  return given.size < enrolled.size ? ATTENDANCE_INCOMPLETE : null;
}

/* ---------- figures ---------- */

export const noCounts = (): AttendanceCounts => ({
  present: 0,
  late: 0,
  absent: 0,
  excused: 0,
});

export const totalOf = (c: AttendanceCounts): number =>
  c.present + c.late + c.absent + c.excused;

/** Those not in class, with or without an excuse. */
export const absentOf = (c: AttendanceCounts): number => c.absent + c.excused;

/** Adds `n` students of a status to the counts of a key (a day, a section, a student). */
export function addCount<K>(
  by: Map<K, AttendanceCounts>,
  key: K,
  status: AttendanceStatus,
  n = 1,
): void {
  const c = by.get(key) ?? noCounts();
  c[status] += n;
  by.set(key, c);
}

export const sumCounts = (
  list: Iterable<AttendanceCounts>,
): AttendanceCounts => {
  const out = noCounts();
  for (const c of list) {
    out.present += c.present;
    out.late += c.late;
    out.absent += c.absent;
    out.excused += c.excused;
  }
  return out;
};

/**
 * «نسبة الحضور»: who came, on time or late, of everyone recorded; one decimal,
 * null when nobody was recorded.
 */
export function attendanceRate(c: AttendanceCounts): number | null {
  const total = totalOf(c);
  return total === 0
    ? null
    : Math.round(((c.present + c.late) * 1000) / total) / 10;
}

/** Most days away first, then the latest absence, then the name. */
export const byAbsence = (
  a: { counts: AttendanceCounts; lastAbsence: IsoDate | null; fullName: string },
  b: { counts: AttendanceCounts; lastAbsence: IsoDate | null; fullName: string },
): number =>
  absentOf(b.counts) - absentOf(a.counts) ||
  b.counts.absent - a.counts.absent ||
  b.counts.late - a.counts.late ||
  (b.lastAbsence ?? "").localeCompare(a.lastAbsence ?? "") ||
  a.fullName.localeCompare(b.fullName, "ar");

/** The school's own order: stage, grade, section, then the branch. */
export const bySection = (
  a: SectionOrder,
  b: SectionOrder,
): number =>
  a.stageOrder - b.stageOrder ||
  a.gradeOrder - b.gradeOrder ||
  a.gradeName.localeCompare(b.gradeName, "ar") ||
  a.sectionName.localeCompare(b.sectionName, "ar") ||
  a.branchName.localeCompare(b.branchName, "ar");
export type SectionOrder = {
  stageOrder: number;
  gradeOrder: number;
  gradeName: string;
  sectionName: string;
  branchName: string;
};

/* ---------- a month of a section (DEC-052) ---------- */

/** The school days of a month that are inside the year. */
export function attendanceDaysOf(month: string, year: YearDates): IsoDate[] {
  const { from, to } = monthRange(month);
  const out: IsoDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1))
    if (isAttendanceDay(d) && d >= year.startDate && d <= year.endDate)
      out.push(d);
  return out;
}

/** The month a calendar opens on: today's, or the nearest one of the year. */
export const attendanceMonthOf = (today: IsoDate, year: YearDates): string =>
  (today > year.endDate
    ? year.endDate
    : today < year.startDate
      ? year.startDate
      : today
  ).slice(0, 7);

/* ---------- following up absences (DEC-052) ---------- */

/** The first day counted: `windowDays` days up to and including today. */
export const followUpFrom = (today: IsoDate, windowDays: number): IsoDate =>
  addDays(today, 1 - windowDays);

/** The guardian was told on the day of the last absence or after it. */
export const isNotified = (
  lastAbsence: IsoDate,
  noticeDay: IsoDate | null,
): boolean => noticeDay !== null && noticeDay >= lastAbsence;

/** Whoever waits for a word first, then the most away, the latest, the name. */
export const byFollowUp = (a: FollowUpRow, b: FollowUpRow): number =>
  Number(a.notified) - Number(b.notified) ||
  b.counts.absent - a.counts.absent ||
  b.lastAbsence.localeCompare(a.lastAbsence) ||
  a.fullName.localeCompare(b.fullName, "ar") ||
  a.studentId.localeCompare(b.studentId);

export const NO_GUARDIAN = "لا ولي أمر مسجلاً لهذا الطالب؛ أضفه من ملف الطالب";
