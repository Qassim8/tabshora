import { z } from "zod";
import { Id, IsoDate, IsoDateTime } from "./common";

export const AttendanceStatus = z.enum([
  "present",
  "absent",
  "late",
  "excused",
]);
export type AttendanceStatus = z.infer<typeof AttendanceStatus>;

/** One roll call for one section on one date (and period). */
export const AttendanceSession = z.object({
  id: Id,
  sectionId: Id,
  branchId: Id,
  academicYearId: Id,
  date: IsoDate,
  /** 0 = whole day; >0 = lesson period if per-period attendance is enabled. */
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

export const SaveAttendanceInput = z.object({
  sectionId: Id,
  date: IsoDate,
  period: z.int().min(0),
  records: z
    .array(
      z.object({
        enrollmentId: Id,
        status: AttendanceStatus,
        note: z.string().nullable(),
      }),
    )
    .min(1),
  editReason: z.string().nullable(),
});
export type SaveAttendanceInput = z.infer<typeof SaveAttendanceInput>;
