/** Daily attendance over HTTP (docs/server/02-api.md §7.11, DEC-051). */
import {
  AbsenceReport,
  AttendanceDay,
  AttendanceSession,
  AttendanceSheet,
} from "@/shared/schemas";
import type { AttendanceRepository } from "../contracts";
import { keyedWriter, type Requester } from "./request";

export const httpAttendance = (request: Requester): AttendanceRepository => {
  const write = keyedWriter(request);
  return {
    day: async (p) => AttendanceDay.parse(await request("/v1/attendance/day", { query: { ...p } })),
    getSheet: async (sectionId, date) =>
      AttendanceSheet.parse(await request("/v1/attendance/sheet", { query: { sectionId, date } })),
    save: async (input, key) => AttendanceSession.parse(await write("PUT", "/v1/attendance/sheet", key, input)),
    absences: async (p) => AbsenceReport.parse(await request("/v1/attendance/absences", { query: { ...p } })),
  };
};
