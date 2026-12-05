import type { Services } from "../contracts";
import { createKernel, type MockOptions } from "./kernel";
import { mockAcademic, mockSchool, mockSession } from "./core";
import { mockPlatforms } from "./platforms";
import { mockAttachments, mockGuardians, mockStudents } from "./students";
import { mockCash, mockFinance } from "./finance";
import {
  mockAttendance,
  mockAudit,
  mockDashboard,
  mockEmployees,
  mockTransport,
} from "./operations";

export type { MockOptions } from "./kernel";

export function createMockServices(opts: MockOptions): Services {
  const k = createKernel(opts);
  return {
    session: mockSession(k),
    school: mockSchool(k),
    academic: mockAcademic(k),
    students: mockStudents(k),
    platforms: mockPlatforms(k),
    attachments: mockAttachments(k),
    guardians: mockGuardians(k),
    finance: mockFinance(k),
    cash: mockCash(k),
    attendance: mockAttendance(k),
    transport: mockTransport(k),
    employees: mockEmployees(k),
    audit: mockAudit(k),
    dashboard: mockDashboard(k),
  };
}
