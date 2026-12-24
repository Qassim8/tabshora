import { z } from "zod";
import {
  ATTENDANCE_REASON,
  addCount,
  editNeedsReason,
  noCounts,
  sheetVersion,
} from "@/shared/attendance";
import {
  AttendanceStatus,
  type AttendanceCounts,
  type AttendanceSheet,
  type SaveAttendanceInput,
} from "@/shared/schemas";

/** The buttons of a row, the usual one first. */
export const STATUSES: readonly AttendanceStatus[] = [
  "present",
  "late",
  "absent",
  "excused",
];

export const sheetNeedsReason = (sheet: AttendanceSheet): boolean =>
  sheet.session !== null && editNeedsReason(sheet.date, sheet.today);

export const attendanceSchema = (needsReason: boolean) =>
  z.object({
    records: z.array(
      z.object({
        status: AttendanceStatus,
        note: z.string().trim().max(200, "الملاحظة أطول من 200 حرف"),
      }),
    ),
    editReason: z
      .string()
      .trim()
      .max(200, "السبب أطول من 200 حرف")
      .refine((v) => !needsReason || v.length > 0, ATTENDANCE_REASON),
  });
export type AttendanceValues = z.infer<ReturnType<typeof attendanceSchema>>;

/** Everyone is present until said otherwise. */
export const attendanceValuesOf = (
  sheet: AttendanceSheet,
): AttendanceValues => ({
  records: sheet.rows.map((r) => ({
    status: r.status ?? "present",
    note: r.note ?? "",
  })),
  editReason: "",
});

export const countValues = (
  statuses: readonly (AttendanceStatus | undefined)[],
): AttendanceCounts => {
  const by = new Map<string, AttendanceCounts>();
  for (const s of statuses) if (s) addCount(by, "all", s);
  return by.get("all") ?? noCounts();
};

export const toAttendanceInput = (
  sheet: AttendanceSheet,
  v: AttendanceValues,
): SaveAttendanceInput => ({
  sectionId: sheet.sectionId,
  date: sheet.date,
  version: sheetVersion(sheet.session),
  records: sheet.rows.map((r, i) => {
    const value = v.records[i];
    return {
      enrollmentId: r.enrollmentId,
      status: value?.status ?? "present",
      // A note says why someone was away or late: none for who came.
      note: value && value.status !== "present" ? value.note || null : null,
    };
  }),
  editReason: v.editReason || null,
});
