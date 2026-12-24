/** Daily attendance per section (DEC-051). */
import { z } from "zod";
import { Id, IsoDate, IsoDateTime } from "./common";

export const AttendanceStatus = z.enum([
  "present",
  "absent",
  "late",
  "excused",
]);
export type AttendanceStatus = z.infer<typeof AttendanceStatus>;

/** One roll call for one section on one date. */
export const AttendanceSession = z.object({
  id: Id,
  sectionId: Id,
  branchId: Id,
  academicYearId: Id,
  date: IsoDate,
  /** 0 = the whole day, the only one recorded; >0 is kept for lesson periods. */
  period: z.int().min(0),
  takenBy: Id,
  takenAt: IsoDateTime,
  updatedBy: Id.nullable(),
  updatedAt: IsoDateTime.nullable(),
});
export type AttendanceSession = z.infer<typeof AttendanceSession>;

/** Unique per (sessionId, enrollmentId). */
export const AttendanceRecord = z.object({
  id: Id,
  sessionId: Id,
  enrollmentId: Id,
  studentId: Id,
  status: AttendanceStatus,
  note: z.string().nullable(),
  editReason: z.string().nullable(),
});
export type AttendanceRecord = z.infer<typeof AttendanceRecord>;

/** The whole section at once: every student enrolled on the day has a status. */
export const SaveAttendanceInput = z.object({
  sectionId: Id,
  date: IsoDate,
  /** `sheetVersion` of what was opened: null when the day was not recorded. */
  version: IsoDateTime.nullable(),
  records: z
    .array(
      z.object({
        enrollmentId: Id,
        status: AttendanceStatus,
        note: z
          .string()
          .trim()
          .max(200, "الملاحظة أطول من 200 حرف")
          .nullable(),
      }),
    )
    .min(1, "لا طلاب في هذه الشعبة")
    .max(500, "عدد الطلاب أكبر من المسموح لشعبة واحدة"),
  editReason: z
    .string()
    .trim()
    .max(200, "السبب أطول من 200 حرف")
    .nullable(),
});
export type SaveAttendanceInput = z.infer<typeof SaveAttendanceInput>;

/* ---------- read models ---------- */

export const AttendanceCounts = z.object({
  present: z.int().min(0),
  late: z.int().min(0),
  absent: z.int().min(0),
  excused: z.int().min(0),
});
export type AttendanceCounts = z.infer<typeof AttendanceCounts>;

const placement = {
  sectionId: Id,
  sectionName: z.string(),
  gradeName: z.string(),
  branchId: Id,
  branchName: z.string(),
};

/** Who recorded a day, and who corrected it last. */
export const AttendanceSessionInfo = z.object({
  takenByName: z.string(),
  takenAt: IsoDateTime,
  updatedByName: z.string().nullable(),
  updatedAt: IsoDateTime.nullable(),
});
export type AttendanceSessionInfo = z.infer<typeof AttendanceSessionInfo>;

export const AttendanceSheet = z.object({
  ...placement,
  date: IsoDate,
  today: IsoDate,
  session: AttendanceSessionInfo.nullable(),
  rows: z.array(
    z.object({
      enrollmentId: Id,
      studentId: Id,
      fullName: z.string(),
      status: AttendanceStatus.nullable(),
      note: z.string().nullable(),
    }),
  ),
  /** The caller may save this day (the right, the date and the year allow it). */
  canSave: z.boolean(),
  /** Why the day cannot be recorded by anyone, or null. */
  problem: z.string().nullable(),
});
export type AttendanceSheet = z.infer<typeof AttendanceSheet>;

export const AttendanceDaySection = z.object({
  ...placement,
  students: z.int().min(0),
  session: AttendanceSessionInfo.nullable(),
  /** null while the section is not recorded. */
  counts: AttendanceCounts.nullable(),
  canSave: z.boolean(),
});
export type AttendanceDaySection = z.infer<typeof AttendanceDaySection>;

/** Every section the caller may see on one day, recorded or not. */
export const AttendanceDay = z.object({
  date: IsoDate,
  today: IsoDate,
  problem: z.string().nullable(),
  sections: z.array(AttendanceDaySection),
  /** Of the recorded sections. */
  counts: AttendanceCounts,
  rate: z.number().nullable(),
});
export type AttendanceDay = z.infer<typeof AttendanceDay>;

export const AbsenceRow = z.object({
  studentId: Id,
  fullName: z.string(),
  ...placement,
  counts: AttendanceCounts,
  lastAbsence: IsoDate.nullable(),
});
export type AbsenceRow = z.infer<typeof AbsenceRow>;

/** «سجل الغياب»: the days of a period, and who was away or late in it. */
export const AbsenceReport = z.object({
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
  counts: AttendanceCounts,
  rate: z.number().nullable(),
  /** The recorded days alone, oldest first. */
  days: z.array(
    z.object({
      date: IsoDate,
      counts: AttendanceCounts,
      rate: z.number().nullable(),
    }),
  ),
  /** Most absent first; whoever was always on time is not listed. */
  students: z.array(AbsenceRow),
});
export type AbsenceReport = z.infer<typeof AbsenceReport>;
