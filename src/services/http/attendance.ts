/** Daily attendance over HTTP (docs/server/02-api.md §7.9.2, DEC-051). */
import { z } from "zod";
import {
  AbsenceFollowUp,
  AbsenceReport,
  AttendanceDay,
  AttendancePolicy,
  AttendanceSession,
  AttendanceSheet,
  IsoDateTime,
  SectionRegister,
  StudentAttendance,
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
    student: async (p) => StudentAttendance.parse(await request("/v1/attendance/student", { query: { ...p } })),
    register: async (p) => SectionRegister.parse(await request("/v1/attendance/register", { query: { ...p } })),
    followUp: async (p) => AbsenceFollowUp.parse(await request("/v1/attendance/follow-up", { query: { ...p } })),
    recordNotice: async (input, key) =>
      z.object({ at: IsoDateTime }).parse(await write("POST", "/v1/attendance/notices", key, input)),
    updatePolicy: async (patch) =>
      AttendancePolicy.parse(await request("/v1/attendance/policy", { method: "PATCH", body: patch })),
  };
};
